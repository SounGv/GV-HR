// Checks the "เทียบ" tab rules of the detailed evaluation report (first month against last month).
// Run: node --experimental-strip-types scripts/check-detail-report-compare.mjs
import assert from "node:assert/strict";
import { changeWords, groupRows, pageOf, personRows, shortName, sortRows, summarize } from "../src/features/appraisal-round/detail-report-compare-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const person = (id, name, nickname, department, position) => ({ participantId: `p-${id}`, employeeId: id, name, nickname, department, position });
const data = {
  people: [
    person("a", "สมชาย ตัวอย่าง (ชาย)", "ชาย", "แผนกคลัง", "พนักงานคลัง"),
    person("b", "สมหญิง สมมติ", "หญิง", "แผนกคลัง", "พนักงานคลัง"),
    person("c", "วิชัย ทดลอง", "ชัย", "แผนกคลัง", "เจ้าหน้าที่"),
    person("d", "นภา ตัวอย่าง", "นภา", "แผนกบัญชี", "เจ้าหน้าที่"),
    person("e", "ปกรณ์ สมมติ", "ปก", "แผนกบัญชี", "เจ้าหน้าที่"),
  ],
  history: {
    rounds: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    people: [
      { employeeId: "a", values: [90, 95, 80] },
      { employeeId: "b", values: [70, null, 85] },
      { employeeId: "c", values: [100, 100, 100] },
      { employeeId: "d", values: [null, 80, 90] },
      { employeeId: "e", values: [60, 70, 65] },
    ],
  },
};

check("a person needs a score in both the first and the last month; the others are counted apart", () => {
  const { rows, missing } = personRows(data);
  assert.equal(missing, 1);
  assert.deepEqual(rows.map((r) => [r.name, r.first, r.last, r.delta]), [["ชาย", 90, 80, -10], ["หญิง", 70, 85, 15], ["ชัย", 100, 100, 0], ["ปก", 60, 65, 5]]);
});
check("one month in the range makes nothing to compare", () => {
  assert.deepEqual(personRows({ ...data, history: { ...data.history, rounds: [{ id: "r1" }] } }), { rows: [], missing: 0 });
});
check("short name: the nickname, else the name without a bracket", () => {
  assert.equal(shortName({ name: "สมชาย ตัวอย่าง (ชาย)", nickname: "" }), "สมชาย ตัวอย่าง");
  assert.equal(shortName({ name: "สมชาย ตัวอย่าง", nickname: " ชาย " }), "ชาย");
});
check("departments: the mean of the first and the last month, groups of fewer than 3 kept apart", () => {
  const g = groupRows(data, "department");
  assert.deepEqual(g.rows.map((r) => [r.name, r.count, r.first, r.last, r.delta]), [["แผนกคลัง", 3, 86.7, 88.3, 1.6]]);
  assert.deepEqual(g.small, [{ name: "แผนกบัญชี", count: 1 }]);
});
check("positions group the same people by position", () => {
  const g = groupRows(data, "position");
  assert.deepEqual(g.rows, []);
  assert.deepEqual(g.small.map((s) => [s.name, s.count]).sort(), [["พนักงานคลัง", 2], ["เจ้าหน้าที่", 2]].sort());
});
check("sorting: biggest drop first, biggest rise first, last month low to high, name", () => {
  const rows = personRows(data).rows;
  assert.deepEqual(sortRows(rows, "drop").map((r) => r.name), ["ชาย", "ชัย", "ปก", "หญิง"]);
  assert.deepEqual(sortRows(rows, "rise").map((r) => r.name), ["หญิง", "ปก", "ชัย", "ชาย"]);
  assert.deepEqual(sortRows(rows, "now").map((r) => r.name), ["ปก", "ชาย", "หญิง", "ชัย"]);
});
check("summary counts the people who dropped, rose and stayed, and names the biggest drop", () => {
  const s = summarize(personRows(data).rows);
  assert.deepEqual([s.down, s.up, s.same, s.total, s.worst?.name], [1, 2, 1, 4, "ชาย"]);
  assert.equal(summarize([]).worst, null);
});
check("pages of 20; a page past the end falls back to the last", () => {
  const rows = Array.from({ length: 45 }, (_, i) => i);
  assert.deepEqual([pageOf(rows, 0).slice.length, pageOf(rows, 2).slice.length, pageOf(rows, 9).page, pageOf(rows, 0).pages], [20, 5, 2, 3]);
  assert.deepEqual(pageOf([], 0), { slice: [], page: 0, pages: 1 });
});
check("a change is always in words", () => {
  assert.equal(changeWords(-12.5), "ลง 12.5 จุด");
  assert.equal(changeWords(3), "ขึ้น 3 จุด");
  assert.equal(changeWords(0), "เท่าเดิม");
});

console.log(`\n${n} checks passed`);
