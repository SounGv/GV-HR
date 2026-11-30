// Checks the department filter of the detailed evaluation report (scopeToDepartments, scopeName).
// Run: node --experimental-strip-types scripts/check-detail-report-scope.mjs
import assert from "node:assert/strict";
import { scopeName, scopeToDepartments } from "../src/features/appraisal-round/detail-report-scope.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

const person = (id, department, total, sheetsAsked, sheetsIn) => ({ employeeId: id, participantId: `p${id}`, department, total, sheetsAsked, sheetsIn, name: id });
const data = {
  roundId: "r3",
  companyAvg: 84,
  progress: { submitted: 9, total: 12 },
  people: [person("a", "คลัง", 90, 4, 4), person("b", "คลัง", 70, 4, 2), person("c", "ขาย", 92, 4, 3)],
  teams: [{ department: "คลัง", count: 2 }, { department: "ขาย", count: 1 }],
  history: {
    rounds: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    company: [80, 82, 84],
    teams: [{ department: "คลัง", values: [70, 75, 80] }, { department: "ขาย", values: [90, 91, 92] }],
    people: [
      { employeeId: "a", values: [80, 85, 90] },
      { employeeId: "b", values: [60, null, 70] },
      { employeeId: "c", values: [90, 91, 92] },
    ],
    others: [{ employeeId: "z", department: "คลัง", values: [100, 100, null] }],
  },
};

check("no department picked: the report as it is", () => {
  assert.equal(scopeToDepartments(data, []), data);
});
check("one department: its people, teams, average and sheets only", () => {
  const s = scopeToDepartments(data, ["คลัง"]);
  assert.deepEqual(s.people.map((p) => p.employeeId), ["a", "b"]);
  assert.deepEqual(s.teams.map((t) => t.department), ["คลัง"]);
  assert.equal(s.companyAvg, 80);
  assert.deepEqual(s.progress, { submitted: 6, total: 8 });
  assert.deepEqual(s.history.teams.map((t) => t.department), ["คลัง"]);
  assert.deepEqual(s.history.others.map((p) => p.employeeId), ["z"]);
});
check("the month line of the group is the plain mean of everyone in it that month, people outside the round included", () => {
  const s = scopeToDepartments(data, ["คลัง"]);
  // r1: a 80, b 60, z 100 -> 80; r2: a 85, z 100 -> 92.5; r3: a 90, b 70 -> 80
  assert.deepEqual(s.history.company, [80, 92.5, 80]);
});
check("the original report is not changed", () => {
  scopeToDepartments(data, ["ขาย"]);
  assert.equal(data.people.length, 3);
  assert.deepEqual(data.history.company, [80, 82, 84]);
});
check("names of the group", () => {
  assert.equal(scopeName([]), null);
  assert.equal(scopeName(["คลัง"]), "คลัง");
  assert.equal(scopeName(["คลัง", "ขาย"]), "แผนกที่เลือก 2 แผนก");
});

console.log(`\n${n} checks passed`);
