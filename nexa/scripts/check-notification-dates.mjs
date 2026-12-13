// A message that people read (in-app notification, LINE text, error text) must show a date as "9 ธ.ค. 2569",
// never the raw "2026-12-09" the API and the database use.
// The check looks at src/features/**/*.ts and src/lib/**/*.ts. A line is a message line when it has Thai text,
// a title:/body: key, or sits inside a createNotification / notify* / broadcastToLineGroups / pushLine* call.
// On such a line, a ${...} that holds a raw date name (workDate, dateLabel, dateIso, isoDate, startDate, endDate,
// expenseDate, dueDate) fails unless it is wrapped in formatDate / formatDateTime / fmtDay / dayText / thaiDay / format*.
// Fix: wrap it in formatDate() from "@/lib/format" (a "YYYY-MM-DD" string works), or keep the label in a variable
// whose name does not look like a raw date (thaiDate, workDateLabel).
// Run: node scripts/check-notification-dates.mjs
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SRC = join(ROOT, "src");

// Tight allow-list for lines that are fine on purpose: { file: "src/...", includes: "text of the line", why: "..." }.
const ALLOW = [];

const RAW_DATE = /\b\w*(?:workDate|dateLabel|dateIso|isoDate|startDate|endDate|expenseDate|dueDate)\b/;
const WRAPPED = /^\s*(?:formatDate|formatDateTime|fmtDay|dayText|thaiDay|format[A-Z]\w*)\s*\(/;
const MESSAGE_CALL = /\b(?:createNotification|notifyApprovalOwners|notifyPermissionHolders|notifyApprovers|broadcastToLineGroups|pushLine\w*)\s*\(/;
const THAI = /[฀-๿]/;
const KEY = /\b(?:title|body)\s*:/;

/** The ${...} expressions on one line, with nested braces handled. */
export function interpolations(line) {
  const out = [];
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] !== "$" || line[i + 1] !== "{") continue;
    let depth = 1;
    let j = i + 2;
    while (j < line.length && depth > 0) {
      if (line[j] === "{") depth++;
      else if (line[j] === "}") depth--;
      j++;
    }
    out.push(line.slice(i + 2, j - 1));
    i = j - 1;
  }
  return out;
}

/** Raw-date interpolations on a line that is a message line; [] when the line is fine. */
export function rawDatesOnLine(line, inMessageCall) {
  const t = line.trim();
  if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return [];
  if (!line.includes("${")) return [];
  if (!(inMessageCall || THAI.test(line) || KEY.test(line))) return [];
  return interpolations(line).filter((e) => !WRAPPED.test(e) && RAW_DATE.test(e));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** Findings for one file's text: [{ line, text, expr }]. */
export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  let depth = 0; // open parentheses of the message call we are inside, 0 when outside
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const startsCall = MESSAGE_CALL.test(line);
    const inCall = depth > 0 || startsCall;
    for (const expr of rawDatesOnLine(line, inCall)) findings.push({ line: i + 1, text: line.trim(), expr });
    if (inCall) {
      const from = depth > 0 ? 0 : line.search(MESSAGE_CALL);
      const rest = line.slice(from);
      depth = Math.max(0, depth + (rest.match(/\(/g) ?? []).length - (rest.match(/\)/g) ?? []).length);
    }
  }
  return findings;
}

// Self-test: the two spots that were wrong must be caught, their fixed forms must pass.
const MUST_FAIL = [
  "    body: `${employee ? displayName(employee) : \"\"} ขอแก้เวลาวันที่ ${input.workDate}`,",
  "  const lines = [`📋 สรุปการลงเวลาที่ต้องตรวจสอบ วันที่ ${dateLabel}`];",
  "        title: `${issueLabel} เมื่อวันที่ ${dateLabel}`,",
  "      await createNotification(c, e, { title: \"x\", body: `${startDate}` });",
];
const MUST_PASS = [
  "    body: `${employee ? displayName(employee) : \"\"} ขอแก้เวลาวันที่ ${workDateLabel}`,",
  "  const lines = [`📋 สรุปการลงเวลาที่ต้องตรวจสอบ วันที่ ${thaiDate}`];",
  "      body: `${name} ยกเลิกคำขอแก้เวลาวันที่ ${formatDate(record.workDate)}`,",
  "    const monthEnd = new Date(`${input.endDate}T00:00:00Z`);",
  "  ปิดรอบวันที่ ${fmtDay(iso(round.endDate))}`;",
];
for (const l of MUST_FAIL) {
  if (scanText(l).length === 0) {
    console.error(`check-notification-dates: self-test broke, this line must be flagged:\n  ${l}`);
    process.exit(2);
  }
}
for (const l of MUST_PASS) {
  if (scanText(l).length > 0) {
    console.error(`check-notification-dates: self-test broke, this line must pass:\n  ${l}`);
    process.exit(2);
  }
}

const bad = [];
for (const base of ["features", "lib"]) {
  const dir = join(SRC, base);
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const rel = relative(ROOT, file).replace(/\\/g, "/");
    for (const f of scanText(readFileSync(file, "utf8"))) {
      if (ALLOW.some((a) => a.file === rel && f.text.includes(a.includes))) continue;
      bad.push(`${rel}:${f.line}  \${${f.expr}} prints a raw date. Wrap it in formatDate(): ${f.text.slice(0, 110)}`);
    }
  }
}

if (bad.length) {
  console.error(`check-notification-dates: ${bad.length} message line(s) show a raw date (2026-12-09) instead of a Thai date (9 ธ.ค. 2569):`);
  for (const b of bad) console.error("  " + b);
  process.exit(1);
}
console.log("check-notification-dates: ok");
