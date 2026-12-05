/**
 * Single-branch mode (owner, 5 Dec 2026: "บริษัทมีสาขาเดียว คำว่าสาขาไม่ได้ใช้ ตัดออกเลยก็ได้").
 *
 * While the company has at most one live (not deleted) branch, nobody sees the word สาขา or a branch choice: the menu item,
 * the employee form field, branch columns and filters are hidden, and new employees get the only branch on their own (so
 * they keep the same clock-in area as everyone else). With two or more branches every screen shows them as before, so
 * adding a second branch brings it all back. The branch record itself stays (the geofence and the QR page use it), and
 * /branches still opens by its address.
 *
 * Pure: safe to import from client and server code. The server count lives in branch-mode-server.ts.
 */

/** True when the company has at most one live branch: hide every branch choice and the word สาขา. */
export function isSingleBranch(branchCount: number): boolean {
  return branchCount <= 1;
}

/** The id of the company's only branch, or null when there are none or several. New employees get this one. */
export function onlyBranchId(branches: readonly { id: string }[] | null | undefined): string | null {
  return branches && branches.length === 1 ? branches[0].id : null;
}

/** Menu items marked `multiBranchOnly` (ตั้งค่าระบบ › สาขา) are left out in single-branch mode. */
export function withoutBranchOnlyItems<G extends { items: readonly { multiBranchOnly?: boolean }[] }>(
  groups: readonly G[],
  singleBranch: boolean,
): G[] {
  if (!singleBranch) return [...groups];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.multiBranchOnly) }) as G);
}
