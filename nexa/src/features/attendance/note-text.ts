// One text for a day's notes: the clock-in note (off-site reason, WFH note, or
// a note HR or an import left) and the off-site clock-out note. Pure, no
// imports, so scripts/check-attendance-clock-out-note.mjs can run it directly.

/**
 * Only an in-note: shown as is (HR and import notes keep reading as before).
 * Only an out-note: "ออก: …". Both: "เข้า: …" then "ออก: …", joined by `sep`.
 */
export function attendanceNoteText(note: string | null | undefined, clockOutNote: string | null | undefined, sep = "\n"): string | null {
  const inText = note?.trim() || null;
  const outText = clockOutNote?.trim() || null;
  if (!outText) return inText;
  if (!inText) return `ออก: ${outText}`;
  return `เข้า: ${inText}${sep}ออก: ${outText}`;
}
