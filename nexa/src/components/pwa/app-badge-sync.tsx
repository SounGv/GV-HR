"use client";

import { useEffect } from "react";
import { useNotifications } from "@/features/notification/hooks";
import { clearAppBadge, syncAppBadge } from "@/lib/app-badge";

/**
 * Keeps the installed-app icon badge in sync with unread in-app notifications.
 * Polls on the same interval as the bell (useNotifications). No UI of its own.
 */
export function AppBadgeSync() {
  const { data } = useNotifications();
  const unread = data?.data?.unread ?? 0;

  useEffect(() => {
    syncAppBadge(unread);
  }, [unread]);

  useEffect(() => () => clearAppBadge(), []);

  return null;
}
