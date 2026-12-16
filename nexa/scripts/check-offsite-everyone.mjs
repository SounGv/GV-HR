// Owner decision of 16 Dec 2026: every role may clock in and out away from the office (and start WFH).
// System roles top up from their preset (rolePermissionKeys), so the self-service list is the one place to keep it.
// Run: node scripts/check-offsite-everyone.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const src = readFileSync(join(root, "src/config/permissions.ts"), "utf8").replace(/\r\n/g, "\n");

const selfService = /export const SELF_SERVICE_PERMISSIONS: string\[\] = \[([\s\S]*?)\n\];/.exec(src)?.[1] ?? "";
assert.ok(selfService, "SELF_SERVICE_PERMISSIONS is gone");
assert.match(selfService, /"attendance:offsite"/, "attendance:offsite must stay in SELF_SERVICE_PERMISSIONS (owner, 16 Dec 2026)");

for (const role of ["Manager", "Employee", "Finance"]) {
  const block = new RegExp(`name: "${role}",[\\s\\S]*?permissions: \\[([\\s\\S]*?)\\],\\n  \\},`).exec(src)?.[1] ?? "";
  assert.ok(block, `${role} preset not found`);
  assert.match(block, /\.\.\.SELF_SERVICE_PERMISSIONS/, `${role} must include SELF_SERVICE_PERMISSIONS so it gets attendance:offsite`);
}
for (const role of ["Super Admin", "HR Manager"]) {
  const block = new RegExp(`name: "${role}",[\\s\\S]*?permissions: \\[([\\s\\S]*?)\\],\\n  \\},`).exec(src)?.[1] ?? "";
  assert.match(block, /"\*"|"attendance:\*"/, `${role} must still grant attendance:offsite through a wildcard`);
}
console.log("ok  every system role gets attendance:offsite");
