/**
 * Total minutes late in a month as "ชม:นาที" ("01:46"), the form HR reads in Favpo's monthly report.
 * "-" for no minutes, so a person who was never late shows nothing here, like a person with no late days.
 */
export function formatLateTime(totalMinutes: number): string {
  const m = Math.round(totalMinutes);
  if (!Number.isFinite(m) || m <= 0) return "-";
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
