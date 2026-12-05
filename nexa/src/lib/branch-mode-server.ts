import { prisma } from "@/lib/prisma";
import { isSingleBranch } from "./branch-mode";

/** Server side of single-branch mode (see branch-mode.ts): one count of the company's live branches. */
export async function isSingleBranchCompany(companyId: string): Promise<boolean> {
  const count = await prisma.branch.count({ where: { companyId, deletedAt: null } });
  return isSingleBranch(count);
}

/**
 * The company's branch id when it has exactly one live branch, else null. A new employee created without a branch
 * (any path: the form, an import row, the API) gets it, so the clock-in area applies to them as it does to everyone.
 */
export async function soleBranchId(companyId: string): Promise<string | null> {
  const rows = await prisma.branch.findMany({ where: { companyId, deletedAt: null }, select: { id: true }, take: 2 });
  return rows.length === 1 ? rows[0].id : null;
}
