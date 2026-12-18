// Checks the pills that show which filters narrow the employee list.
// Run: node --experimental-strip-types scripts/check-employee-active-filters.mjs
import assert from "node:assert/strict";
import { activeEmployeeFilters } from "../src/features/employee/active-filters.ts";

const base = {
  search: "",
  departmentIds: [],
  positionIds: [],
  status: null,
  employmentType: null,
  departmentOptions: [{ value: "d1", label: "คลังสินค้า" }],
  positionOptions: [{ value: "p1", label: "พนักงานแพ็ค" }],
  statusLabel: (s) => ({ ACTIVE: "ทำงานอยู่" })[s] ?? s,
  employmentLabel: (t) => ({ DAILY: "รายวัน" })[t] ?? t,
};
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("no filter, no pill", () => assert.deepEqual(activeEmployeeFilters(base), []));
check("blank search does not count", () => assert.deepEqual(activeEmployeeFilters({ ...base, search: "   " }), []));
check("every filter shows, in screen order", () => {
  const r = activeEmployeeFilters({ ...base, search: " สมชาย ", departmentIds: ["d1"], positionIds: ["p1"], status: "ACTIVE", employmentType: "DAILY" });
  assert.deepEqual(
    r.map((f) => f.label),
    ["คำค้น: สมชาย", "แผนก: คลังสินค้า", "ตำแหน่ง: พนักงานแพ็ค", "สถานะ: ทำงานอยู่", "การจ้าง: รายวัน"],
  );
  assert.deepEqual(r.map((f) => f.kind), ["search", "department", "position", "status", "employment"]);
});
check("one pill per picked department or position, carrying its id", () => {
  const r = activeEmployeeFilters({ ...base, departmentIds: ["d1", "d2"] });
  assert.deepEqual(r, [
    { kind: "department", id: "d1", label: "แผนก: คลังสินค้า" },
    { kind: "department", id: "d2", label: "แผนก: ไม่ทราบชื่อ" },
  ]);
});

console.log(`\n${n} checks passed`);
