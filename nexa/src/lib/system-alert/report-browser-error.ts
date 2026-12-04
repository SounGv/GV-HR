import { api } from "@/lib/api/client";

/**
 * Called by the error pages ("เปิดหน้านี้ไม่ได้") so the admins hear about a screen that crashed in
 * someone's browser. An error with a digest came from the server, which already reported it.
 * Best effort: a failure here never shows to the person.
 */
export function reportBrowserError(error: (Error & { digest?: string }) | undefined): void {
  if (!error || error.digest) return;
  try {
    const message = `${error.name || "Error"}: ${error.message || "ไม่มีข้อความ"}`.slice(0, 1000);
    api.post("/api/system-alert/browser-error", { path: window.location.pathname.slice(0, 300), message }).catch(() => {});
  } catch {
    // nothing to do: the person already sees the error page
  }
}
