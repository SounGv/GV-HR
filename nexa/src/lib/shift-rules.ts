// Pure rules for picking one day's shift. No imports, so scripts/check-shift-default.mjs can run it
// without a database. lib/attendance-shift.ts does the queries and calls these.

export interface ShiftMinutes {
  startMin: number;
  endMin: number;
}

/**
 * One row of a person's standing-shift history (EmployeeDefaultShift) as minutes.
 * `shift` null = "company default from this date" (how a standing shift is cleared).
 * `effectiveFrom` is a Bangkok calendar date, "YYYY-MM-DD".
 */
export interface DefaultShiftRow {
  effectiveFrom: string;
  shift: ShiftMinutes | null;
  saturdayFull: boolean;
}

/**
 * Batch result: the per-day shifts keyed "employeeId|YYYY-MM-DD" (the Map itself, so every
 * existing caller keeps working) plus each person's standing-shift history keyed by employeeId,
 * sorted by effectiveFrom ascending. A plain Map that a caller built by hand has no history.
 */
export class ShiftMap extends Map<string, ShiftMinutes> {
  defaults = new Map<string, DefaultShiftRow[]>();
}

export function parseHHMM(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

export function toDefaultRow(row: {
  effectiveFrom: Date | string;
  saturdayFull: boolean;
  template: { startTime: string; endTime: string } | null;
}): DefaultShiftRow {
  return {
    effectiveFrom: typeof row.effectiveFrom === "string" ? row.effectiveFrom : row.effectiveFrom.toISOString().slice(0, 10),
    shift: row.template ? { startMin: parseHHMM(row.template.startTime), endMin: parseHHMM(row.template.endTime) } : null,
    saturdayFull: row.saturdayFull,
  };
}

/** The history row that applies on `dateKey` ("YYYY-MM-DD"): the latest effectiveFrom on or before it. */
export function currentDefaultRow(history: DefaultShiftRow[] | undefined, dateKey: string): DefaultShiftRow | undefined {
  let found: DefaultShiftRow | undefined;
  for (const row of history ?? []) {
    if (row.effectiveFrom <= dateKey) found = row;
    else break; // sorted ascending: nothing later can apply
  }
  return found;
}

/**
 * The standing shift for one day. On a Saturday it applies only when HR switched on
 * saturdayFull for that person; otherwise Saturday keeps `companyDefault` (the company
 * Saturday rule), so loading standing shifts does not move anyone's Saturday until HR
 * decides that rule. That exception exists only where the company Saturday really is a half day
 * (`companyHalfDay`); for staff who already work a full Saturday (daily workers) the standing shift
 * applies on Saturday like any other day. `workDate` is UTC midnight of the Bangkok date, so
 * getUTCDay() is right.
 */
export function standingShiftFor(
  row: DefaultShiftRow | undefined,
  workDate: Date,
  companyDefault: ShiftMinutes,
  companyHalfDay = false,
): ShiftMinutes {
  if (!row?.shift) return companyDefault;
  if (workDate.getUTCDay() === 6 && companyHalfDay && !row.saturdayFull) return companyDefault;
  return { startMin: row.shift.startMin, endMin: row.shift.endMin };
}

/**
 * Order of precedence for one (person, day): the shift HR rostered for that date, then the
 * person's standing shift in force on that date, then the company default. `companyDefault`
 * is passed in already computed for that day (it depends on weekday and employment type), with
 * `companyHalfDay` saying whether that default is the Saturday half day.
 */
export function pickShift(
  map: Map<string, ShiftMinutes>,
  employeeId: string,
  workDate: Date,
  companyDefault: ShiftMinutes,
  companyHalfDay = false,
): ShiftMinutes {
  const dateKey = workDate.toISOString().slice(0, 10);
  const day = map.get(`${employeeId}|${dateKey}`);
  if (day) return day;
  const history = map instanceof ShiftMap ? map.defaults.get(employeeId) : undefined;
  return standingShiftFor(currentDefaultRow(history, dateKey), workDate, companyDefault, companyHalfDay);
}
