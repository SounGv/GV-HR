/* GV One service worker — Web Push only.
 *
 * An earlier service worker cached Next.js chunks and served stale assets after redeploys, which crashed the app.
 * This one never touches fetch or caches. Its only jobs: show a push message, and open the right page when it is tapped.
 * On activation it also deletes any cache the old worker left behind.
 */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      } catch {
        /* ignore */
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* not JSON: fall back to the defaults below */
  }
  const title = data.title || "GV One";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "มีการแจ้งเตือนใหม่",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag || "gv-one",
      renotify: true,
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/notifications" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/notifications";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of all) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
