// Checks the department filter of the detailed evaluation report (scopeToDepartments, scopeName).
// Run: node --experimental-strip-types scripts/check-detail-report-scope.mjs
import assert from "node:assert/strict";
import { scopeName, scopeToDepartments, scopeToPositions } from "../src/features/appraisal-round/detail-report-scope.ts";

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

// A position filter: a (คลัง, เจ้าหน้าที่) 90 prev 80, b (คลัง, หัวหน้า) 70 prev 75, c (ขาย, เจ้าหน้าที่) 92 prev 90, d (คลัง, เจ้าหน้าที่) 80 prev null.
const withPos = {
  ...data,
  people: [
    { ...person("a", "คลัง", 90, 4, 4), position: "เจ้าหน้าที่", prev: 80 },
    { ...person("b", "คลัง", 70, 4, 2), position: "หัวหน้า", prev: 75 },
    { ...person("c", "ขาย", 92, 4, 3), position: "เจ้าหน้าที่", prev: 90 },
    { ...person("d", "คลัง", 80, 2, 2), position: "เจ้าหน้าที่", prev: null },
  ],
  history: {
    ...data.history,
    people: [...data.history.people, { employeeId: "d", values: [null, 70, 80] }],
  },
};
check("no position picked: the report as it is", () => {
  assert.equal(scopeToPositions(withPos, []), withPos);
});
check("one position: its people, rebuilt teams, average and sheets only", () => {
  const s = scopeToPositions(withPos, ["เจ้าหน้าที่"]);
  assert.deepEqual(s.people.map((p) => p.employeeId), ["a", "c", "d"]);
  assert.equal(s.companyAvg, 87.3);
  assert.deepEqual(s.progress, { submitted: 9, total: 10 });
  const store = s.teams.find((t) => t.department === "คลัง");
  assert.deepEqual({ count: store.count, avg: store.avg, min: store.min, max: store.max, prevAvg: store.prevAvg, delta: store.delta }, { count: 2, avg: 85, min: 80, max: 90, prevAvg: 80, delta: 5 });
  assert.deepEqual(s.teams.map((t) => t.department), ["ขาย", "คลัง"]);
});
check("the month lines of a position are the mean of its people, people outside the round are dropped", () => {
  const s = scopeToPositions(withPos, ["เจ้าหน้าที่"]);
  // r1: a 80, c 90 -> 85; r2: a 85, c 91, d 70 -> 82; r3: a 90, c 92, d 80 -> 87.3
  assert.deepEqual(s.history.company, [85, 82, 87.3]);
  assert.deepEqual(s.history.teams.find((t) => t.department === "คลัง").values, [80, 77.5, 85]);
  assert.deepEqual(s.history.others, []);
});
check("department and position together narrow to the people in both", () => {
  const s = scopeToPositions(scopeToDepartments(withPos, ["คลัง"]), ["เจ้าหน้าที่"]);
  assert.deepEqual(s.people.map((p) => p.employeeId), ["a", "d"]);
});
check("names of a position group", () => {
  assert.equal(scopeName([], ["เจ้าหน้าที่"]), "เจ้าหน้าที่");
  assert.equal(scopeName([], ["เจ้าหน้าที่", "หัวหน้า"]), "ตำแหน่งที่เลือก 2 ตำแหน่ง");
  assert.equal(scopeName(["คลัง"], ["หัวหน้า"]), "กลุ่มที่เลือก");
});

console.log(`\n${n} checks passed`);
