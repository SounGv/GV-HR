/**
 * Pure rules for setting up next year's leave entitlements from this year's
 * (no imports; checked by `node --experimental-strip-types scripts/check-leave-rollover.mjs` and `scripts/check-leave-rules.mjs`).
 *
 * The new year starts from the same entitlement each person had, with nothing used.
 * Annual leave can also carry over what is left, up to a cap HR chooses.
 */

export const PAID_TYPES = ["SICK", "PERSONAL", "ANNUAL"] as const;
export type PaidType = (typeof PAID_TYPES)[number];

export interface PrevBalance {
  type: string;
  totalDays: number;
  usedDays: number;
  totalHours: number;
  /** Days of `totalDays` that were carried in from the year before (0 or missing for rows made before this was recorded). */
  carriedDays?: number;
}

export interface NewBalance {
  type: PaidType;
  totalDays: number;
  totalHours: number;
  /** Days carried over from last year (annual leave only), already included in `totalDays`. */
  carried: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const isPaid = (t: string): t is PaidType => (PAID_TYPES as readonly string[]).includes(t);

/**
 * One person's next-year rows from the rows given (`planPerson` fills in the types with no row). Carry-over only applies to
 * annual leave: the unused days, never more than `carryAnnualCap` (0 = no carry-over).
 *
 * The new total is the fixed yearly entitlement (last year's total minus what was carried into it) plus this
 * year's carry, so the entitlement never snowballs: 6 days with 3 carried in is a base of 6, not 9, and a year
 * later the base is still 6 (Favpo keeps a fixed yearly entitlement the same way).
 */
export function rolloverBalances(prev: readonly PrevBalance[], carryAnnualCap: number): NewBalance[] {
  const out: NewBalance[] = [];
  for (const p of prev) {
    if (!isPaid(p.type)) continue;
    const base = Math.max(0, r1(p.totalDays - (p.carriedDays ?? 0)));
    const left = Math.max(0, p.totalDays - p.usedDays);
    const carried = p.type === "ANNUAL" && carryAnnualCap > 0 ? r1(Math.min(carryAnnualCap, left)) : 0;
    out.push({ type: p.type, totalDays: r1(base + carried), totalHours: p.totalHours, carried });
  }
  return out;
}

/** The company's default entitlement for a person with no row of that type yet (as `getBalancesFor` shows it). */
export interface DefaultQuota {
  days: Record<PaidType, number>;
  hours: Partial<Record<PaidType, number>>;
}

export interface PersonRow extends NewBalance {
  /** The source-year balance this row was made from (a made-up one when `fromDefault`). */
  from: PrevBalance;
  /** The source year had no annual row, so the company default with 0 used was taken as last year's. */
  fromDefault: boolean;
}

export interface PersonPlan {
  create: PersonRow[];
  /** The new year already has a row of this type: never overwritten. */
  alreadyExists: number;
  /** Daily-wage staff with no annual row in the source year: their quota is 0 without a row, so no row is made. */
  dailyNoRow: number;
  /** No annual row and no hire date: whether they worked the whole source year is unknown, so no carry-over. */
  hireDateUnknown: number;
  /** No annual row and hired after 1 Jan of the source year: no carry from the default. */
  hiredDuringYear: number;
}

/**
 * Whether the person worked the whole source year. `hireDate` is the Bangkok calendar date as UTC midnight
 * (or null when HR never filled it in).
 */
export type ServiceInYear = "full" | "partial" | "unknown";
export function serviceInYear(hireDate: Date | null, fromYear: number): ServiceInYear {
  if (!hireDate || Number.isNaN(hireDate.getTime())) return "unknown";
  return hireDate.getTime() <= Date.UTC(fromYear, 0, 1) ? "full" : "partial";
}

/**
 * One active person's new-year rows (D3, 5 Dec 2026).
 *
 * - A row the source year has rolls over as it always did (`rolloverBalances`).
 * - A type with no source row needs no row in the new year: the person keeps the company default, which
 *   `getBalancesFor` shows for a type with no row. So sick and personal leave are never made from the default.
 * - Annual leave with no source row means "never used" (rows are only made on the first approval or an HR edit),
 *   so it may carry min(default, cap), but only for someone who worked the whole source year. The row is made only
 *   when that carry is above 0 (total = default + carry). Someone hired during or after the source year carries
 *   nothing from the default, and someone with no hire date is skipped and counted so HR can fill it in.
 *
 * `defaults` is null for daily-wage staff: their default is 0, and leaving them without a row shows the same 0
 * while still giving them the company default if HR later moves them to a monthly wage.
 */
export function planPerson(
  prev: readonly PrevBalance[],
  defaults: DefaultQuota | null,
  carryAnnualCap: number,
  existingTypes: ReadonlySet<string>,
  service: ServiceInYear,
): PersonPlan {
  const create: PersonRow[] = [];
  let dailyNoRow = 0;
  let alreadyExists = 0;
  let hireDateUnknown = 0;
  let hiredDuringYear = 0;
  for (const type of PAID_TYPES) {
    const real = prev.find((p) => p.type === type);
    if (!real && type !== "ANNUAL") continue; // keeps the company default without a row
    if (existingTypes.has(type)) {
      alreadyExists++;
      continue;
    }
    if (real) {
      create.push({ ...rolloverBalances([real], carryAnnualCap)[0], from: real, fromDefault: false });
      continue;
    }
    if (!defaults) {
      dailyNoRow++;
      continue;
    }
    const from: PrevBalance = { type, totalDays: defaults.days[type] ?? 0, usedDays: 0, totalHours: defaults.hours[type] ?? 0, carriedDays: 0 };
    const row = rolloverBalances([from], carryAnnualCap)[0];
    if (row.carried <= 0) continue; // nothing to carry: the default alone needs no row
    if (service === "unknown") hireDateUnknown++;
    else if (service === "partial") hiredDuringYear++;
    else create.push({ ...row, from, fromDefault: true });
  }
  return { create, alreadyExists, dailyNoRow, hireDateUnknown, hiredDuringYear };
}

/** Create is refused (server and screen) while the company runs on the system fallback instead of its own numbers. */
export const NOT_CONFIGURED_MESSAGE =
  "บริษัทยังไม่ได้ตั้งสิทธิ์ลาต่อปี ไปตั้งที่ ข้อมูลบริษัท ส่วน สิทธิ์ลาต่อปี ก่อน แล้วกด ดูตัวอย่างก่อนสร้าง อีกครั้ง";

/** Years must be sensible: the new year comes after the old one, and not more than 5 years later. */
export function yearsProblem(fromYear: number, toYear: number): string | null {
  if (!Number.isInteger(fromYear) || !Number.isInteger(toYear)) return "ปีไม่ถูกต้อง";
  if (toYear <= fromYear) return "ปีใหม่ต้องมากกว่าปีเดิม";
  if (toYear - fromYear > 5) return "ปีใหม่ห่างจากปีเดิมเกินไป";
  return null;
}
