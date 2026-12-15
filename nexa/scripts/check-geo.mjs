// The GPS "signal unclear" rule on the check-in screens (lib/geo.ts isVagueFix): a fix is vague when it may be off by more than
// half the branch radius. It only changes what the screen says; the server's geofence answer does not use it.
// Run: node scripts/check-geo.mjs
import assert from "node:assert/strict";
import { isVagueFix, checkGeofence } from "../src/lib/geo.ts";

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}\n${e.message}`);
  }
}

check("accuracy over half the radius is vague", () => {
  assert.equal(isVagueFix(60, 100), true);
  assert.equal(isVagueFix(50.1, 100), true);
});

check("accuracy up to half the radius is not vague (the edge is not vague)", () => {
  assert.equal(isVagueFix(50, 100), false);
  assert.equal(isVagueFix(5, 100), false);
});

check("a missing accuracy or radius is never vague", () => {
  assert.equal(isVagueFix(null, 100), false);
  assert.equal(isVagueFix(undefined, 100), false);
  assert.equal(isVagueFix(80, null), false);
  assert.equal(isVagueFix(80, undefined), false);
});

check("the server geofence ignores accuracy", () => {
  const r = checkGeofence({ lat: 13.7563, lng: 100.5018 }, { lat: 13.7563, lng: 100.5018, radiusMeters: 100 });
  assert.equal(r.withinRadius, true);
  assert.equal(r.distance, 0);
});

if (failed) process.exit(1);
