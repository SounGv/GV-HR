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
 * What the filtered group is called on the page: the department itself, or "แผนกที่เลือก 3 แผนก". It follows words such as
 * คะแนนเฉลี่ย with no space, so it starts with a word, not a number ("คะแนนเฉลี่ยแผนกที่เลือก 3 แผนก").
 */
export function scopeName(departments: readonly string[]): string | null {
  if (departments.length === 0) return null;
  return departments.length === 1 ? departments[0]! : `แผนกที่เลือก ${departments.length} แผนก`;
}

function mean(values: readonly (number | null)[]): number | null {
  const real = values.filter((v): v is number => v !== null);
  return real.length === 0 ? null : Math.round((real.reduce((s, v) => s + v, 0) / real.length) * 10) / 10;
}
