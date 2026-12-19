"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { deletePushSubscription, fetchPushStatus, savePushMuted, savePushSubscription } from "./api";
import type { PushGroup } from "./groups";

export type PushState =
  | "loading"
  | "unsupported" // this browser cannot receive Web Push
  | "needs-install" // iPhone/iPad: only works once the app is on the home screen
  | "off-server" // the server has no VAPID keys yet
  | "blocked" // the person denied notifications in the browser
  | "ready" // can be switched on
  | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Everything the card and the settings page need to switch phone notifications on or off for this device. */
export function usePush() {
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined); // undefined = not read yet
  const [supported, setSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [needsInstall, setNeedsInstall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(ok);
    if (!ok) {
      // iOS Safari tab: the APIs are missing until the app is on the home screen.
      setNeedsInstall(isIos() && !isStandalone());
      setEndpoint(null);
      return;
    }
    setPermission(Notification.permission);
    setNeedsInstall(isIos() && !isStandalone());
    currentSubscription()
      .then((s) => setEndpoint(s?.endpoint ?? null))
      .catch(() => setEndpoint(null));
  }, []);

  const status = useQuery({
    queryKey: ["push", "status", endpoint ?? ""],
    queryFn: () => fetchPushStatus(endpoint ?? undefined),
    enabled: endpoint !== undefined,
    staleTime: 60_000,
  });
  const server = status.data?.data;

  let state: PushState = "loading";
  if (supported === false) state = needsInstall ? "needs-install" : "unsupported";
  else if (needsInstall) state = "needs-install";
  else if (supported && endpoint !== undefined && server) {
    if (!server.configured) state = "off-server";
    else if (endpoint && server.subscribed) state = "on";
    else if (permission === "denied") state = "blocked";
    else state = "ready";
  }

  const enable = useCallback(async () => {
    if (!server?.publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== "granted") return;
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(server.publicKey) }));
      await savePushSubscription(sub.toJSON());
      setEndpoint(sub.endpoint);
      await status.refetch();
    } catch {
      setError("เปิดการแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }, [server?.publicKey, status]);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await deletePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setEndpoint(null);
      await status.refetch();
    } catch {
      setError("ปิดการแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }, [status]);

  const setMuted = useCallback(
    async (muted: PushGroup[]) => {
      if (!endpoint) return;
      setError(null);
      try {
        await savePushMuted(endpoint, muted);
        await status.refetch();
      } catch {
        setError("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
      }
    },
    [endpoint, status],
  );

  return { state, busy, error, mutedGroups: server?.mutedGroups ?? [], enable, disable, setMuted };
}
