// Maternity leave (ลาคลอด): wired into the type list, labels, report columns, and kept out of balance deduction and hourly leave.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const prisma = read("prisma/schema.prisma");
assert.match(prisma, /enum LeaveType \{[^}]*\bMATERNITY\b[^}]*\}/s, "enum LeaveType has MATERNITY");
assert.match(read("prisma/migrations/20261219090000_add_maternity_leave_type/migration.sql"), /ADD VALUE 'MATERNITY'/);

assert.match(read("src/features/leave/schema.ts"), /LEAVE_TYPES = \[[^\]]*"MATERNITY"/);
assert.match(read("src/features/leave/types.ts"), /"MATERNITY"/);
assert.match(read("src/features/leave/labels.tsx"), /MATERNITY: "ลาคลอด"/);
assert.match(read("src/features/leave/service.ts"), /MATERNITY: "ลาคลอด"/);

// No quota and no balance deduction yet (the allowed days are still HR's decision).
const days = read("src/features/leave/days.ts");
assert.match(days, /return type === "ANNUAL" \|\| type === "SICK" \|\| type === "PERSONAL";/);
assert.doesNotMatch(days, /HOURLY_LEAVE_TYPES = \[[^\]]*MATERNITY/);

// Whole days only, and women only (server side backstop).
assert.match(read("src/features/leave/schema.ts"), /type !== "MATERNITY" \|\| \(d\.unit === "DAY" && !d\.halfDay\)/);
assert.match(read("src/features/leave/service.ts"), /ลาคลอดใช้ได้เฉพาะพนักงานหญิง/);

// The three reports each know the type.
const report = read("src/features/report/service.ts");
assert.match(report, /key: "maternity", group: "ลา \(วัน\)", label: "ลาคลอด"/);
assert.match(report, /key: "maternity", label: "ลาคลอด ใช้ไป \(วัน\)"/);
assert.match(report, /"HOLIDAY_SWAP", "MATERNITY"\]/);
assert.match(read("src/features/report/leave-detail.ts"), /\["UNPAID", "OTHER", "MATERNITY"\]/);
assert.match(read("src/features/report/quick-filters.ts"), /key: "MATERNITY"/);

console.log("maternity leave checks passed");
