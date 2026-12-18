/** Shared by the leave and attendance-correction (แก้เวลา) approval queues. */

/** Most requests one "อนุมัติที่เลือก" can carry (owner rule: one confirmation covers a batch of at most 100 identical changes). */
export const BULK_APPROVE_MAX = 100;

export type BulkApproveResult = {
  /** Ids approved, in the order they were sent. */
  done: string[];
  /** The request that stopped the run, with the server's message; null when every request went through. */
  failed: { id: string; message: string } | null;
  /** Ids never tried because an earlier one failed. */
  skipped: string[];
};

/**
 * Approves the requests one after another through the same call as the single "อนุมัติ" button, so every request is
 * checked by the server on its own (balance, who may approve, status). Stops at the first failure and leaves the rest
 * untouched, so HR sees exactly where it stopped instead of a half-guessed result.
 */
export async function runBulkApprove(ids: string[], approve: (id: string) => Promise<unknown>): Promise<BulkApproveResult> {
  const unique = [...new Set(ids)];
  if (unique.length > BULK_APPROVE_MAX) throw new RangeError(`อนุมัติครั้งละไม่เกิน ${BULK_APPROVE_MAX} รายการ`);
  const done: string[] = [];
  for (let i = 0; i < unique.length; i++) {
    try {
      await approve(unique[i]);
      done.push(unique[i]);
    } catch (err) {
      return { done, failed: { id: unique[i], message: err instanceof Error ? err.message : "ไม่สำเร็จ" }, skipped: unique.slice(i + 1) };
    }
  }
  return { done, failed: null, skipped: [] };
}
