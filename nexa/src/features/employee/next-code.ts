/**
 * The code to prefill for a new employee, from every code the company has ever used (deleted employees included,
 * because a used code can never be taken again).
 *
 * The company's own scheme wins: when plain numbers (1001, 1002…) outnumber "EMP0001"-style codes, the next number
 * after the highest one is suggested, padded to the same width. Otherwise the EMP sequence continues, starting at
 * EMP0001. Before 5 Dec 2026 it always suggested EMP codes, so HR typing fast got a second scheme mixed into the
 * numeric one. The field stays editable either way.
 */
export function nextEmployeeCode(codes: readonly string[]): string {
  const trimmed = codes.map((c) => c.trim());
  const numeric = trimmed.filter((c) => /^\d+$/.test(c));
  const emp = trimmed.flatMap((c) => /^EMP(\d+)$/i.exec(c)?.[1] ?? []);
  if (numeric.length > emp.length) {
    const width = Math.max(...numeric.map((c) => c.length));
    return String(Math.max(...numeric.map(Number)) + 1).padStart(width, "0");
  }
  return `EMP${String(Math.max(0, ...emp.map(Number)) + 1).padStart(4, "0")}`;
}
