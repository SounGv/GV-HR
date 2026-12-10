import type { DetailOverview } from "./detail-report-types";

/**
 * The detailed report narrowed to some departments, for the department filter on every tab (mock-report-filters-v5.html). Display
 * only: no score is recalculated, the numbers are the same people's numbers regrouped.
 *
 * - people, teams and the people outside the round keep only the chosen departments;
 * - the average and the answer sheets (sent of asked) count only those people;
 * - the month line for the whole group is the plain mean of the chosen people's scores each month (everyone the history knows in
 *   those departments, including people not in this round), since a per-department mean cannot be weighted without head-counts.
 *
 * Checked by `node --experimental-strip-types scripts/check-detail-report-scope.mjs`.
 */
export function scopeToDepartments(data: DetailOverview, departments: readonly string[]): DetailOverview {
  if (departments.length === 0) return data;
  const keep = new Set(departments);
  const people = data.people.filter((p) => keep.has(p.department));
  const ids = new Set(people.map((p) => p.employeeId));
  const histPeople = data.history.people.filter((p) => ids.has(p.employeeId));
  const others = (data.history.others ?? []).filter((p) => keep.has(p.department));
  const series = [...histPeople, ...others].map((p) => p.values);
  const company = data.history.rounds.map((_, i) => mean(series.map((v) => v[i] ?? null)));
  return {
    ...data,
    people,
    teams: data.teams.filter((t) => keep.has(t.department)),
    companyAvg: mean(people.map((p) => p.total)),
    progress: { submitted: people.reduce((s, p) => s + p.sheetsIn, 0), total: people.reduce((s, p) => s + p.sheetsAsked, 0) },
    history: {
      ...data.history,
      company,
      teams: data.history.teams.filter((t) => keep.has(t.department)),
      people: histPeople,
      ...(data.history.others ? { others } : {}),
    },
  };
}

/**
 * The report narrowed to some positions (ตำแหน่ง), applied after the department filter. Display only, like the department filter.
 *
 * - people keep only the chosen positions, and the average and the answer sheets count only them;
 * - the teams are rebuilt from those people (count, mean, lowest, highest, change from each person's previous score), since a
 *   department's own numbers include people of other positions;
 * - the month lines are the plain mean of the chosen people's scores each month. People outside the round are dropped: the report
 *   does not know their position.
 *
 * Checked by `node --experimental-strip-types scripts/check-detail-report-scope.mjs`.
 */
export function scopeToPositions(data: DetailOverview, positions: readonly string[]): DetailOverview {
  if (positions.length === 0) return data;
  const keep = new Set(positions);
  const people = data.people.filter((p) => keep.has(p.position));
  const ids = new Set(people.map((p) => p.employeeId));
  const departmentOf = new Map(people.map((p) => [p.employeeId, p.department]));
  const histPeople = data.history.people.filter((p) => ids.has(p.employeeId));
  const rounds = data.history.rounds;
  const departments = [...new Set(people.map((p) => p.department))];
  const teams = departments
    .map((department) => {
      const mine = people.filter((p) => p.department === department);
      const scores = mine.map((p) => p.total);
      const avg = mean(scores) as number;
      const prevAvg = mean(mine.map((p) => p.prev));
      const delta = prevAvg === null ? null : Math.round((avg - prevAvg) * 10) / 10;
      return { department, count: scores.length, avg, min: Math.min(...scores), max: Math.max(...scores), prevAvg, delta, scores };
    })
    .sort((a, b) => b.avg - a.avg);
  return {
    ...data,
    people,
    teams,
    companyAvg: mean(people.map((p) => p.total)),
    progress: { submitted: people.reduce((s, p) => s + p.sheetsIn, 0), total: people.reduce((s, p) => s + p.sheetsAsked, 0) },
    history: {
      ...data.history,
      company: rounds.map((_, i) => mean(histPeople.map((p) => p.values[i] ?? null))),
      teams: departments.map((department) => ({
        department,
        values: rounds.map((_, i) => mean(histPeople.filter((p) => departmentOf.get(p.employeeId) === department).map((p) => p.values[i] ?? null))),
      })),
      people: histPeople,
      ...(data.history.others ? { others: [] } : {}),
    },
  };
}

/**
 * What the filtered group is called on the page: the department or position itself, or "แผนกที่เลือก 3 แผนก" / "ตำแหน่งที่เลือก 3
 * ตำแหน่ง", or "กลุ่มที่เลือก" when both filters are on. It follows words such as คะแนนเฉลี่ย with no space, so it starts with a
 * word, not a number ("คะแนนเฉลี่ยแผนกที่เลือก 3 แผนก").
 */
export function scopeName(departments: readonly string[], positions: readonly string[] = []): string | null {
  if (departments.length === 0 && positions.length === 0) return null;
  if (positions.length === 0) return departments.length === 1 ? departments[0]! : `แผนกที่เลือก ${departments.length} แผนก`;
  if (departments.length === 0) return positions.length === 1 ? positions[0]! : `ตำแหน่งที่เลือก ${positions.length} ตำแหน่ง`;
  return "กลุ่มที่เลือก";
}

function mean(values: readonly (number | null)[]): number | null {
  const real = values.filter((v): v is number => v !== null);
  return real.length === 0 ? null : Math.round((real.reduce((s, v) => s + v, 0) / real.length) * 10) / 10;
}
