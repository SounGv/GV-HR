/**
 * Home-screen / dock badge for the installed PWA (Badging API).
 *
 * Works when the app is installed: iOS/iPadOS 16.4+ (needs notification
 * permission to *show*), Windows/macOS Chrome/Edge. Android Chrome does not
 * paint this number on the launcher icon — it only shows a dot for unread
 * system notifications (Web Push, features/push, makes that dot appear while the app is closed).
 */

export function syncAppBadge(unread: number): void {
  if (typeof navigator === "undefined") return;
  try {
    if (unread > 0) {
      void navigator.setAppBadge?.(Math.min(unread, 99));
    } else {
      void navigator.clearAppBadge?.();
    }
  } catch {
    // Unsupported or denied — the in-app bell still shows the count.
  }
}

export function clearAppBadge(): void {
  if (typeof navigator === "undefined") return;
  try {
    void navigator.clearAppBadge?.();
  } catch {
    // ignore
  }
}
