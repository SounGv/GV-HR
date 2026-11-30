// Checks the peer count per person used for the warning in the cross-team picker.
// Run: node --experimental-strip-types scripts/check-peer-load.mjs
import assert from "node:assert/strict";
import { crowdedPeople, PEER_COMFORT, peerLoads } from "../src/features/appraisal-round/peer-load-rules.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("existing and new pairs are counted per person, a pair listed twice counts once", () => {
  const loads = peerLoads(["a|x", "a|y"], [{ participantId: "a", raterId: "z" }, { participantId: "a", raterId: "x" }, { participantId: "b", raterId: "x" }]);
  assert.equal(loads.get("a"), 3);
  assert.equal(loads.get("b"), 1);
});
check("only people above the comfortable number are flagged, the most crowded first", () => {
  assert.equal(PEER_COMFORT, 3);
  const loads = new Map([["a", 3], ["b", 5], ["c", 4], ["d", 1]]);
  assert.deepEqual(crowdedPeople(loads), [{ id: "b", peers: 5 }, { id: "c", peers: 4 }]);
  assert.deepEqual(crowdedPeople(loads, 5), []);
});
check("nothing to add and nothing existing flags nobody", () => {
  assert.deepEqual(crowdedPeople(peerLoads([], [])), []);
});

console.log(`\n${n} checks passed`);
