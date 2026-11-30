/**
 * How many peer raters each person would have after pairs are added (the cross-team picker). Pure and import-free so
 * `node --experimental-strip-types scripts/check-peer-load.mjs` can run it. A warning only: nothing here blocks a pair or changes a score.
 */

/** Peer reviews are most useful from a few colleagues; many more per person tire the raters and thin each opinion. */
export const PEER_COMFORT = 3;

/** Peers per person, from the pairs already in the round (keys "personId|raterId") and the pairs about to be added. */
export function peerLoads(existingKeys: Iterable<string>, newPairs: readonly { participantId: string; raterId: string }[]): Map<string, number> {
  const seen = new Set<string>();
  const loads = new Map<string, number>();
  const add = (person: string, rater: string) => {
    const key = `${person}|${rater}`;
    if (seen.has(key)) return;
    seen.add(key);
    loads.set(person, (loads.get(person) ?? 0) + 1);
  };
  for (const key of existingKeys) {
    const [person, rater] = key.split("|");
    if (person && rater) add(person, rater);
  }
  for (const p of newPairs) add(p.participantId, p.raterId);
  return loads;
}

/** The people with more peers than `limit`, most crowded first. */
export function crowdedPeople(loads: ReadonlyMap<string, number>, limit: number = PEER_COMFORT): { id: string; peers: number }[] {
  return [...loads.entries()]
    .filter(([, n]) => n > limit)
    .map(([id, peers]) => ({ id, peers }))
    .sort((a, b) => b.peers - a.peers || a.id.localeCompare(b.id));
}
