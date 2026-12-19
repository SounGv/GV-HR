"use client";

import { useEffect } from "react";
import { useNotifications } from "@/features/notification/hooks";
import { useAuth } from "@/features/auth/auth-context";
import { useLeave } from "@/features/leave/hooks";
import { useOvertime } from "@/features/overtime/hooks";
import { useAttendanceCorrections } from "@/features/attendance-correction/hooks";
import { clearAppBadge, syncAppBadge } from "@/lib/app-badge";

/**
 * Keeps the installed-app icon badge in sync with what waits for the person: unread in-app notifications plus requests
 * they can approve (the same queues the "อนุมัติ" tab counts, so react-query shares the data). No UI of its own.
 */
export function AppBadgeSync() {
  const { canAny } = useAuth();
  const { data } = useNotifications();
  const canApproveLeave = canAny(["leave:approve", "leave:manage"]);
  const canApproveOt = canAny(["overtime:approve", "overtime:manage"]);
  const canApproveCorrection = canAny(["attendance:approve", "attendance:manage"]);
  const leave = useLeave("team", "PENDING", { enabled: canApproveLeave });
  const ot = useOvertime("team", "PENDING", { enabled: canApproveOt });
  const correction = useAttendanceCorrections("team", "PENDING", { enabled: canApproveCorrection });

  const total =
    (data?.data?.unread ?? 0) +
    (leave.data?.data.length ?? 0) +
    (ot.data?.data.length ?? 0) +
    (correction.data?.data.length ?? 0);

  useEffect(() => {
    syncAppBadge(total);
  }, [total]);

  useEffect(() => () => clearAppBadge(), []);

  return null;
}
