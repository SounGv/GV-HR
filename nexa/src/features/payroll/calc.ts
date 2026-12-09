/**
 * HOURLY base hours for a period: clocked (+ paid-leave credit) minus approved
 * OT hours. Without this, OT hours inside the same clock span are paid once in
 * base at 1× and again on the OT line at the full multiplier (~2.5× total).
 */
export function hourlyBaseHours(clockedHours: number, approvedOtHours: number): number {
  const clocked = Number.isFinite(clockedHours) ? Math.max(0, clockedHours) : 0;
  const ot = Number.isFinite(approvedOtHours) ? Math.max(0, approvedOtHours) : 0;
  return Math.max(0, clocked - ot);
}

/**
 * Marks the lines computePayroll() builds itself, so they are told apart from
 * HR-typed or imported extra lines that may carry the same label.
 */
export type LineKind = "base" | "ot" | "loan" | "tax" | "sso";

export interface LineItem {
  label: string;
  amount: number;
  kind?: LineKind;
}

const SYSTEM_LINE_LABEL = {
  ot: "ค่าล่วงเวลา (OT)",
  loan: "หักชำระเงินกู้",
  tax: "ภาษีหัก ณ ที่จ่าย",
  sso: "ประกันสังคม",
} as const;

/**
 * Amount of a system-built line on a stored payslip. Payslips stored before
 * `kind` existed have no kind on any line, so those fall back to the label.
 */
export function systemLineAmount(
  slip: { earnings: { label: string; amount: number; kind?: string }[]; deductions: { label: string; amount: number; kind?: string }[] },
  kind: keyof typeof SYSTEM_LINE_LABEL,
): number {
  const lines = kind === "ot" ? slip.earnings : slip.deductions;
  const legacy = ![...slip.earnings, ...slip.deductions].some((l) => l.kind);
  const hit = legacy ? lines.find((l) => l.label === SYSTEM_LINE_LABEL[kind]) : lines.find((l) => l.kind === kind);
  return hit?.amount ?? 0;
}

export interface PayrollComputation {
  earnings: LineItem[];
  deductions: LineItem[];
  gross: number;
  totalDeductions: number;
  net: number;
}

export type CompensationType = "MONTHLY" | "DAILY" | "HOURLY";

/** Personal tax deductions the employee has declared (all annual amounts/counts). */
export interface TaxDeductionInputs {
  spouseNoIncome?: boolean; // คู่สมรสไม่มีเงินได้ — 60,000/ปี
  childrenStandard?: number; // บุตรลดหย่อนคนละ 30,000/ปี
  childrenEnhanced?: number; // บุตรคนที่ 2 เป็นต้นไป เกิดปี 2561+ — คนละ 60,000/ปี
  parentCareCount?: number; // อุปการะบิดามารดา — คนละ 30,000/ปี, สูงสุด 4 คน
  lifeInsurance?: number; // เบี้ยประกันชีวิตที่จ่ายจริงในปีนี้
  healthInsurance?: number; // เบี้ยประกันสุขภาพที่จ่ายจริงในปีนี้ — รวมกับประกันชีวิตไม่เกิน 100,000
}

export interface PayrollInput {
  // Whatever this period's base pay already comes out to — a fixed monthly
  // amount for MONTHLY, or dailyRate × days-actually-worked / hourlyRate ×
  // hours-actually-worked for DAILY/HOURLY (the caller does that
  // multiplication; this function only needs the result). Only changes the
  // earnings line's label, not how it's summed.
  baseSalary: number;
  compensationType?: CompensationType;
  allowances?: number; // fixed monthly allowances (position, cost of living…)
  overtime?: number; // approved OT amount for the period
  bonus?: number;
  otherEarnings?: number;
  providentFundRate?: number; // employee PF contribution, % of base salary
  loan?: number; // monthly loan repayment
  advance?: number; // salary advance recovery
  // Approved unpaid-leave days within this period — deducted at the same
  // daily rate (baseSalary / 30) the overtime calc already uses, so the two
  // stay consistent with each other. Only meaningful for MONTHLY employees —
  // DAILY/HOURLY pay is already computed from days/hours actually worked, so
  // an unpaid-leave day was never counted as worked in the first place and
  // deducting it again here would double-count it.
  unpaidLeaveDays?: number;
  // Approved hour-unit unpaid leave in this period, deducted at
  // unpaidLeaveHourRate (the hourly value of the person's pay — see
  // unpaidHourRate below; owner's call, 2026-11-12).
  unpaidLeaveHours?: number;
  unpaidLeaveHourRate?: number;
  // Workdays with no clock-in and no approved leave of any type covering
  // them — detected by the caller from attendance + shift + leave records.
  // Same day-rate deduction as unpaid leave, but shown as its own line so
  // HR can tell "approved unpaid leave" apart from "just didn't show up".
  // Currently always 0 from every real caller — no code path confirms a
  // genuine unexcused absence today (see pendingReviewDays below). Kept as
  // a distinct input so a future "HR confirms this day as absent" review
  // action has somewhere real to feed into.
  absentDays?: number;
  // Workdays with no clock-in, no approved leave, AND no confirmed-absent
  // decision yet — i.e. "we don't know what happened." NOT deducted (amount
  // stays 0); shown as an informational line so HR sees it needs review
  // instead of it silently vanishing or silently costing the employee pay.
  pendingReviewDays?: number;
  // Count of workdays clocked in later than the expected start + grace —
  // deducted at the company's configured flat rate per occurrence.
  lateOccurrences?: number;
  lateDeductionPerOccurrence?: number;
  // HR-entered ad-hoc line items for this period (bonus/allowance/advance/other
  // that don't come from an automatic source like approved OT) — added on top
  // of the computed lines below, and included in gross/deduction/net totals.
  extraEarnings?: LineItem[];
  extraDeductions?: LineItem[];
  // Employee-declared personal tax deductions — only affects the withholding
  // tax estimate below, never a separate deduction line item.
  taxDeductions?: TaxDeductionInputs;
}

const BASE_PAY_LABEL: Record<CompensationType, string> = {
  MONTHLY: "เงินเดือน",
  DAILY: "ค่าจ้างรายวัน",
  HOURLY: "ค่าจ้างรายชั่วโมง",
};

/** Thailand personal income tax brackets (annual net taxable income). */
const TAX_BRACKETS: { upTo: number; rate: number }[] = [
  { upTo: 150_000, rate: 0 },
  { upTo: 300_000, rate: 0.05 },
  { upTo: 500_000, rate: 0.1 },
  { upTo: 750_000, rate: 0.15 },
  { upTo: 1_000_000, rate: 0.2 },
  { upTo: 2_000_000, rate: 0.25 },
  { upTo: 5_000_000, rate: 0.3 },
  { upTo: Infinity, rate: 0.35 },
];

/** Progressive annual income tax on net taxable income. */
export function annualIncomeTax(annualTaxable: number): number {
  let tax = 0;
  let lower = 0;
  for (const b of TAX_BRACKETS) {
    if (annualTaxable <= lower) break;
    tax += (Math.min(annualTaxable, b.upTo) - lower) * b.rate;
    lower = b.upTo;
  }
  return Math.max(0, tax);
}

/**
 * Compute a monthly payslip (Thailand).
 *  - Social Security: 5% of wage, floored at 1,650 / capped at 15,000 → 83–750 THB.
 *  - Provident fund: employee % of base salary (optional).
 *  - Withholding tax: monthly estimate = annualIncomeTax(annualized income −
 *    50% expense (cap 100k) − 60k personal allowance − SS (cap 9k) − PF −
 *    employee-declared personal deductions) / 12.
 */
export function computePayroll(input: PayrollInput): PayrollComputation {
  const salary = Math.round(input.baseSalary);
  const allowances = Math.round(input.allowances ?? 0);
  const overtime = Math.round(input.overtime ?? 0);
  const bonus = Math.round(input.bonus ?? 0);
  const other = Math.round(input.otherEarnings ?? 0);
  const pfRate = Math.max(0, input.providentFundRate ?? 0);
  const loan = Math.round(input.loan ?? 0);
  const advance = Math.round(input.advance ?? 0);
  const unpaidLeaveDays = Math.max(0, input.unpaidLeaveDays ?? 0);
  const unpaidLeaveDeduction = Math.round((salary / 30) * unpaidLeaveDays);
  const unpaidLeaveHours = Math.max(0, input.unpaidLeaveHours ?? 0);
  const unpaidHourDeduction = Math.round(unpaidLeaveHours * Math.max(0, input.unpaidLeaveHourRate ?? 0));
  const absentDays = Math.max(0, input.absentDays ?? 0);
  const absenceDeduction = Math.round((salary / 30) * absentDays);
  const pendingReviewDays = Math.max(0, input.pendingReviewDays ?? 0);
  const lateOccurrences = Math.max(0, input.lateOccurrences ?? 0);
  const lateDeduction = Math.round(lateOccurrences * (input.lateDeductionPerOccurrence ?? 0));

  const earnings: LineItem[] = [{ label: BASE_PAY_LABEL[input.compensationType ?? "MONTHLY"], amount: salary, kind: "base" }];
  if (allowances) earnings.push({ label: "ค่าตำแหน่ง/เบี้ยเลี้ยง", amount: allowances });
  if (overtime) earnings.push({ label: "ค่าล่วงเวลา (OT)", amount: overtime, kind: "ot" });
  if (bonus) earnings.push({ label: "โบนัส", amount: bonus });
  if (other) earnings.push({ label: "รายได้อื่นๆ", amount: other });
  for (const e of input.extraEarnings ?? []) {
    if (e.amount) earnings.push({ label: e.label, amount: Math.round(e.amount) });
  }
  const gross = earnings.reduce((s, e) => s + e.amount, 0);

  // Daily-wage staff aren't enrolled in Social Security yet — no deduction
  // for them until that's set up. The 1,650 floor otherwise fires even on a
  // genuine ฿0 wage (an employee with no attendance this period, whatever
  // their compensationType — this isn't DAILY-specific), producing a
  // negative payslip for someone who didn't get paid anything.
  const ssBase = Math.min(Math.max(salary, 1650), 15000);
  const socialSecurity =
    input.compensationType === "DAILY" || salary === 0 ? 0 : Math.min(Math.round(ssBase * 0.05), 750);
  const providentFund = Math.round(salary * (pfRate / 100));

  const personalAllowance = 60_000;
  const ssAnnual = Math.min(socialSecurity * 12, 9_000);
  const pfAnnual = providentFund * 12;

  const td = input.taxDeductions ?? {};
  const spouseDeduction = td.spouseNoIncome ? 60_000 : 0;
  const childrenDeduction =
    Math.max(0, td.childrenStandard ?? 0) * 30_000 + Math.max(0, td.childrenEnhanced ?? 0) * 60_000;
  const parentCareDeduction = Math.min(Math.max(0, td.parentCareCount ?? 0), 4) * 30_000;
  const insuranceDeduction = Math.min((td.lifeInsurance ?? 0) + (td.healthInsurance ?? 0), 100_000);
  const personalTaxDeductions = spouseDeduction + childrenDeduction + parentCareDeduction + insuranceDeduction;

  const fixedAnnualDeductions = personalAllowance + ssAnnual + pfAnnual + personalTaxDeductions;
  function annualTaxOn(annualIncomeAmount: number): number {
    const expenseDeduction = Math.min(annualIncomeAmount * 0.5, 100_000);
    const taxable = Math.max(0, annualIncomeAmount - expenseDeduction - fixedAnnualDeductions);
    return annualIncomeTax(taxable);
  }

  // Withholding estimate splits recurring pay (salary + allowances — repeats
  // every period, so it's fair to annualize ×12) from one-off pay (OT,
  // bonus, otherEarnings, ad-hoc extraEarnings — happened only THIS period).
  // The old code multiplied the *whole* gross (including one-off amounts)
  // by 12 before estimating tax — a ฿50,000 December bonus on a ฿20,000
  // salary annualized to ฿840,000 instead of the correct ~฿290,000, wildly
  // overtaxing that one payslip. This follows the Revenue Department's
  // standard method for irregular income instead: tax the recurring income
  // annualized normally (spread across 12 months), then tax the one-off
  // amount as a full addition to that annual figure and withhold the entire
  // *incremental* tax it causes in this period alone (not divided by 12,
  // since the one-off amount itself isn't recurring).
  const recurringMonthly = salary + allowances;
  const oneOffThisPeriod = overtime + bonus + other + (input.extraEarnings ?? []).reduce((s, e) => s + Math.round(e.amount || 0), 0);
  const annualRecurring = recurringMonthly * 12;
  const taxOnRecurring = annualTaxOn(annualRecurring);
  const taxOnRecurringPlusOneOff = annualTaxOn(annualRecurring + oneOffThisPeriod);
  const tax = Math.round(taxOnRecurring / 12) + Math.round(taxOnRecurringPlusOneOff - taxOnRecurring);

  const deductions: LineItem[] = [];
  if (socialSecurity) deductions.push({ label: "ประกันสังคม", amount: socialSecurity, kind: "sso" });
  if (tax) deductions.push({ label: "ภาษีหัก ณ ที่จ่าย", amount: tax, kind: "tax" });
  if (providentFund) deductions.push({ label: "กองทุนสำรองเลี้ยงชีพ", amount: providentFund });
  if (loan) deductions.push({ label: "หักชำระเงินกู้", amount: loan, kind: "loan" });
  if (advance) deductions.push({ label: "หักเบิกล่วงหน้า", amount: advance });
  if (unpaidLeaveDeduction) deductions.push({ label: "หักลาไม่รับค่าจ้าง", amount: unpaidLeaveDeduction });
  if (unpaidHourDeduction) {
    const hoursLabel = Math.round(unpaidLeaveHours * 100) / 100;
    deductions.push({ label: `หักลาไม่รับค่าจ้าง (${hoursLabel} ชม.)`, amount: unpaidHourDeduction });
  }
  if (absenceDeduction) deductions.push({ label: `หักขาดงาน (${absentDays} วัน)`, amount: absenceDeduction });
  if (pendingReviewDays) {
    deductions.push({ label: `รอตรวจสอบเวลาเข้า-ออก (${pendingReviewDays} วัน) — ยังไม่หักเงิน`, amount: 0 });
  }
  if (lateDeduction) deductions.push({ label: `หักมาสาย (${lateOccurrences} ครั้ง)`, amount: lateDeduction });
  for (const d of input.extraDeductions ?? []) {
    if (d.amount) deductions.push({ label: d.label, amount: Math.round(d.amount) });
  }
  const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);

  return { earnings, deductions, gross, totalDeductions, net: gross - totalDeductions };
}

const MONTHS_TH = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/** "2026-07" → "กรกฎาคม 2569" (Buddhist year). */
export function periodLabel(period: string): string {
  const [y, m] = period.split("-").map(Number);
  if (!y || !m) return period;
  return `${MONTHS_TH[m - 1]} ${y + 543}`;
}

export function isValidPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

/**
 * What one hour of unpaid leave takes off: daily rate ÷ 8 (DAILY), the hourly
 * rate (HOURLY), or salary ÷ 30 ÷ 8 (MONTHLY — the same ÷30 day the full-day
 * unpaid deduction uses, split into 8 hours).
 */
export function unpaidHourRate(emp: { compensationType: string; baseSalary: unknown; dailyRate: unknown; hourlyRate: unknown }): number {
  if (emp.compensationType === "DAILY") return Number(emp.dailyRate ?? 0) / 8;
  if (emp.compensationType === "HOURLY") return Number(emp.hourlyRate ?? 0);
  return Number(emp.baseSalary ?? 0) / 30 / 8;
}

/** One approved hourly unpaid-leave request and that day's scans, for unpaidHoursCharged. */
export interface UnpaidHourCase {
  /** MONTHLY / DAILY / HOURLY. */
  pay: string;
  hours: number;
  /** Leave day "YYYY-MM-DD" and Bangkok wall-clock "HH:mm" times. */
  date: string;
  startTime: string | null;
  endTime: string | null;
  clockInAt: Date | null;
  clockOutAt: Date | null;
}

const BANGKOK_OFFSET_MS = 7 * 3_600_000;
const atBangkok = (date: string, time: string) => new Date(`${date}T${time}:00Z`).getTime() - BANGKOK_OFFSET_MS;

/**
 * How many hours of an approved hourly unpaid leave come off the pay.
 *
 * MONTHLY: all of them (the salary does not depend on scans).
 * DAILY: all of them on a day with a clock-in (that day is paid in full);
 * none on a day with no clock-in (the day is already unpaid).
 * HOURLY: only the part of the leave that falls inside the clocked span,
 * because pay already counts clocked hours only; leaving at 15:00 for a
 * 15:00-17:00 leave means those hours were never paid.
 */
export function unpaidHoursCharged(c: UnpaidHourCase): number {
  if (c.pay === "DAILY") return c.clockInAt ? c.hours : 0;
  if (c.pay !== "HOURLY") return c.hours;
  if (!c.clockInAt || !c.clockOutAt || !c.startTime || !c.endTime) return 0;
  const start = Math.max(atBangkok(c.date, c.startTime), c.clockInAt.getTime());
  const end = Math.min(atBangkok(c.date, c.endTime), c.clockOutAt.getTime());
  return end > start ? Math.round(((end - start) / 3_600_000) * 100) / 100 : 0;
}

