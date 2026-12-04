// Checks which install sheet each phone browser gets, with real user-agent strings. A wrong sheet sends people to buttons
// their browser does not have (iPhone Chrome used to get the Safari steps, whose share button sits elsewhere).
// Run: node --experimental-strip-types scripts/check-install-kind.mjs
import assert from "node:assert/strict";
import { installKind, iosOutsideSafari, iosVersion } from "../src/components/pwa/install-kind.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const facts = (userAgent, extra = {}) => ({ userAgent, platform: "iPhone", maxTouchPoints: 5, standalone: false, hasInstallEvent: false, ...extra });

const SAFARI_17 = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
const CHROME_IOS_17 = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1";
const CHROME_IOS_16_4 = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/112.0.5615.46 Mobile/15E148 Safari/604.1";
const CHROME_IOS_16_3 = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/110.0.5481.83 Mobile/15E148 Safari/604.1";
const FIREFOX_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/121.0 Mobile/15E148 Safari/605.1.15";
const LINE_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/13.21.0";
const IPAD_DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36";
const ANDROID_LINE = "Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.144 Mobile Safari/537.36 Line/14.0.0";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

check("Safari on iPhone gets the Safari steps, with no 'open in Safari' note", () => {
  assert.equal(installKind(facts(SAFARI_17)), "ios");
  assert.equal(iosOutsideSafari(SAFARI_17), false);
});
check("Chrome on iPhone with iOS 16.4 or later gets Chrome's own steps", () => {
  assert.equal(installKind(facts(CHROME_IOS_17)), "ios-chrome");
  assert.equal(installKind(facts(CHROME_IOS_16_4)), "ios-chrome");
});
check("Chrome on iOS older than 16.4 cannot add to the home screen, so it gets the Safari steps and the note", () => {
  assert.equal(installKind(facts(CHROME_IOS_16_3)), "ios");
  assert.equal(iosOutsideSafari(CHROME_IOS_16_3), true);
});
check("Firefox on iPhone gets the Safari steps and the note", () => {
  assert.equal(installKind(facts(FIREFOX_IOS)), "ios");
  assert.equal(iosOutsideSafari(FIREFOX_IOS), true);
});
check("LINE's own browser gets the open-in-browser sheet on both phones", () => {
  assert.equal(installKind(facts(LINE_IOS)), "inapp");
  assert.equal(installKind(facts(ANDROID_LINE, { platform: "Linux armv8l" })), "inapp");
});
check("an iPad in desktop mode is still treated as an iPad (Safari steps)", () => {
  assert.equal(installKind(facts(IPAD_DESKTOP, { platform: "MacIntel", maxTouchPoints: 5 })), "ios");
  assert.equal(iosVersion(IPAD_DESKTOP), null);
});
check("Android Chrome gets the install button only once Chrome says it can install", () => {
  assert.equal(installKind(facts(ANDROID_CHROME, { platform: "Linux armv8l", hasInstallEvent: true })), "android");
  assert.equal(installKind(facts(ANDROID_CHROME, { platform: "Linux armv8l" })), "android-manual");
});
check("nothing is offered on a computer or when opened from the home-screen icon", () => {
  assert.equal(installKind(facts(WINDOWS, { platform: "Win32", maxTouchPoints: 0 })), null);
  assert.equal(installKind(facts(CHROME_IOS_17, { standalone: true })), null);
});

console.log(`\n${n} checks passed`);
