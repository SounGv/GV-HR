/**
 * Pure helpers of the month-by-month line chart of the detailed evaluation report (mock-trend-chart-v3.html): the change of each
 * month from the one before, and the axis the chart is drawn on. No imports, so
 * `node --experimental-strip-types scripts/check-detail-report-trend.mjs` can run it. Display only: no score is recalculated.
 */

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The change of each month from the nearest earlier month that has a score; null for the first month and for a month without a score. */
export function stepsOf(values: readonly (number | null)[]): (number | null)[] {
  let before: number | null = null;
  return values.map((v) => {
    if (v === null) return null;
    const d = before === null ? null : r1(v - before);
    before = v;
    return d;
  });
}

/** Lowest tick of the score axis: a multiple of 5 three points under the lowest score, never above 90 and never below 0. The top is always 100. */
export function axisLow(series: readonly (readonly (number | null)[])[]): number {
  const real = series.flat().filter((v): v is number => v !== null);
  if (real.length === 0) return 60;
  return Math.min(90, Math.max(0, Math.floor((Math.min(...real) - 3) / 5) * 5));
}

/** Half-height of the up and down bars in points: the biggest change rounded up to an even number, at least 4, so a small wobble never fills the strip. */
export function stepScale(steps: readonly (number | null)[]): number {
  const big = Math.max(0, ...steps.map((d) => (d === null ? 0 : Math.abs(d))));
  return Math.max(4, Math.ceil(big / 2) * 2);
}

/** Where the label of a change sits on the line: above a rising segment, below a falling one (so it never covers the line). */
export const stepIsUp = (d: number): boolean => d >= 0;
