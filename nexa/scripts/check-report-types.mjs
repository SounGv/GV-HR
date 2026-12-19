// Every report type needs a name, a period kind and a branch in the report service, and the types that read someone
// else's data need the same permission the matching page asks for. Catches a type added in schema.ts only.
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../src/features/report/${f}`, import.meta.url), "utf8");
const schema = read("schema.ts");
const service = read("service.ts");
const perms = read("permissions.ts");

const list = schema.match(/export const REPORT_TYPES = \[([\s\S]*?)\] as const/);
if (!list) throw new Error("REPORT_TYPES not found");
const types = [...list[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);

const block = (name) => {
  const m = schema.match(new RegExp(`export const ${name}[^=]*= \\{([\\s\\S]*?)\\n\\};`));
  if (!m) throw new Error(`${name} not found`);
  return m[1];
};
const labels = block("REPORT_LABELS");
const periods = block("REPORT_PERIOD_KIND");

const bad = [];
for (const t of types) {
  if (!new RegExp(`^\\s*${t}:`, "m").test(labels)) bad.push(`${t}: no label`);
  if (!new RegExp(`^\\s*${t}:\\s*"(month|year|none)"`, "m").test(periods)) bad.push(`${t}: no period kind`);
  // employees, training and the others end the function; each named type must have its own branch, except training (the tail).
  if (t !== "training" && !new RegExp(`query\\.type === "${t}"`).test(service)) bad.push(`${t}: no branch in service.ts`);
}
for (const t of ["assets", "recruitment", "shift", "turnover", "payroll", "appraisal_detail"]) {
  if (!new RegExp(`^\\s*${t}:\\s*"\\w+:\\w+"`, "m").test(perms)) bad.push(`${t}: no permission in permissions.ts`);
}
if (bad.length) {
  console.error("Report types out of step:\n  " + bad.join("\n  "));
  process.exit(1);
}
console.log(`ok  ${types.length} report types have a label, a period kind, a service branch and (where needed) a permission`);
