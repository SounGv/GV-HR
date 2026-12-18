/** One removable pill under the employee list's filters: what is filtering the list right now. */
export type ActiveFilter =
  | { kind: "search"; label: string }
  | { kind: "department"; id: string; label: string }
  | { kind: "position"; id: string; label: string }
  | { kind: "status"; label: string }
  | { kind: "employment"; label: string };

type Option = { value: string; label: string };

/**
 * Lists every filter in force, in the order the boxes sit on screen, so HR can see why a person is missing and drop one
 * filter at a time. An id with no name in the options (still loading, or deleted) shows as "ไม่ทราบชื่อ" rather than
 * vanishing, because it still filters the list.
 */
export function activeEmployeeFilters(input: {
  search: string;
  departmentIds: string[];
  positionIds: string[];
  status: string | null;
  employmentType: string | null;
  departmentOptions: Option[];
  positionOptions: Option[];
  statusLabel: (s: string) => string;
  employmentLabel: (t: string) => string;
}): ActiveFilter[] {
  const name = (opts: Option[], id: string) => opts.find((o) => o.value === id)?.label ?? "ไม่ทราบชื่อ";
  const out: ActiveFilter[] = [];
  const q = input.search.trim();
  if (q) out.push({ kind: "search", label: `คำค้น: ${q}` });
  for (const id of input.departmentIds) out.push({ kind: "department", id, label: `แผนก: ${name(input.departmentOptions, id)}` });
  for (const id of input.positionIds) out.push({ kind: "position", id, label: `ตำแหน่ง: ${name(input.positionOptions, id)}` });
  if (input.status) out.push({ kind: "status", label: `สถานะ: ${input.statusLabel(input.status)}` });
  if (input.employmentType) out.push({ kind: "employment", label: `การจ้าง: ${input.employmentLabel(input.employmentType)}` });
  return out;
}
