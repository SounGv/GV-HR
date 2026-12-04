/**
 * Which install sheet suits a browser, decided from what the browser reports about itself. Kept apart from the sheet so a check
 * script can run it (scripts/check-install-kind.mjs), because a wrong guess sends people to buttons their browser does not have.
 *  - android: Chrome on Android said the app is installable, so the sheet's button opens Chrome's own install dialog.
 *  - android-manual: Android without that signal; the sheet lists the browser menu steps.
 *  - ios: Safari on iPhone or iPad (and any iPhone browser that cannot add to the home screen): the three taps in Safari.
 *  - ios-chrome: Chrome on iOS 16.4 or later, which can add to the home screen itself from its own share button.
 *  - inapp: inside LINE, Facebook and similar apps, where installing is impossible; the sheet says how to open the browser.
 * null means nothing is offered: a computer, or the app already opened from its home-screen icon.
 */
export type InstallKind = "android" | "android-manual" | "ios" | "ios-chrome" | "inapp";

export interface BrowserFacts {
  userAgent: string;
  /** navigator.platform; iPads report "MacIntel". */
  platform: string;
  maxTouchPoints: number;
  /** Opened from the home-screen icon (display-mode standalone, or navigator.standalone on iOS). */
  standalone: boolean;
  /** Chrome on Android fired beforeinstallprompt. */
  hasInstallEvent: boolean;
}

/** iOS version from a user agent such as "CPU iPhone OS 17_2 like Mac OS X", as [major, minor]; null when absent (iPadOS desktop mode). */
export function iosVersion(userAgent: string): [number, number] | null {
  const m = /OS (\d+)_(\d+)/.exec(userAgent);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function installKind(b: BrowserFacts): InstallKind | null {
  const ua = b.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (b.platform === "MacIntel" && b.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  if (!isIos && !isAndroid) return null;
  if (b.standalone) return null;
  if (/\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|; wv\)/.test(ua)) return "inapp";
  if (isIos) {
    // Chrome on iPhone adds to the home screen from iOS 16.4; on an older iOS only Safari can, so those people get the Safari steps.
    // An iPad in desktop mode reports no version and no CriOS, so it stays on the Safari steps too.
    if (/CriOS\//.test(ua)) {
      const v = iosVersion(ua);
      if (v && (v[0] > 16 || (v[0] === 16 && v[1] >= 4))) return "ios-chrome";
    }
    return "ios";
  }
  return b.hasInstallEvent ? "android" : "android-manual";
}

/** True when the Safari steps are shown inside another iPhone browser, so the sheet must say to open the page in Safari first. */
export function iosOutsideSafari(userAgent: string): boolean {
  return /CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//.test(userAgent);
}
