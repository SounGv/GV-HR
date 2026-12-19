"use client";

import { useEffect } from "react";

/**
 * Service-worker upkeep (no registration here).
 *
 * An earlier PWA service worker cached Next.js chunks and, after redeploys, served stale assets that crashed the app.
 * Today's /sw.js never caches or intercepts a request: it only shows Web Push messages (features/push). It is registered
 * only when a person switches phone notifications on. Here, on every load, we delete any cache an old worker left behind and
 * ask an existing registration to update, so a device still holding the old worker picks up the new file.
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => void r.update().catch(() => {})))
        .catch(() => {});
    }
    if (typeof caches !== "undefined") {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
  }, []);

  return null;
}
