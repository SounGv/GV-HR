"use client";

import { useCallback, useMemo } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAiAccess } from "@/features/ai/hooks";
import {
  MOBILE_EMPLOYEE_GROUPS,
  MOBILE_HR_GROUPS,
  type MobileMenuGroup,
} from "@/config/mobile-menu";
import { phoneMenuZones } from "@/config/mobile-menu-more";
import { useMenuVisibility } from "./use-menu-visibility";

function filterGroups(
  groups: MobileMenuGroup[],
  can: (perm: string) => boolean,
  isVisible: (id: string) => boolean,
) {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => can(item.permission) && isVisible(item.id)),
    }))
    .filter((group) => group.items.length > 0);
}

export interface MobileMenuGroups {
  groups: MobileMenuGroup[];
  /** Index into `groups` where the HR/manager zone starts — used to draw a
   * divider so those sections read as a distinct zone from the personal
   * quick-menu above, without hiding anything the account already has
   * permission to see. */
  hrStartIndex: number;
}

/** Shared across the "บริการ" full-menu view and the Home quick-menu section. */
export function useMobileMenuGroups(): MobileMenuGroups {
  const { can } = useAuth();
  const { isVisible } = useMenuVisibility();
  // Grant-only users have no ai:read claim; match the desktop sidebar check.
  const { data: aiAccess } = useAiAccess();

  const canMenu = useCallback(
    (permission: string) =>
      can(permission) || (permission === "ai:read" && !!aiAccess?.data.allowed),
    [aiAccess?.data.allowed, can],
  );

  return useMemo(() => {
    const zones = phoneMenuZones(MOBILE_EMPLOYEE_GROUPS, MOBILE_HR_GROUPS);
    const employee = filterGroups(zones.employee, canMenu, isVisible);
    const hr = filterGroups(zones.hr, canMenu, isVisible);
    return { groups: [...employee, ...hr], hrStartIndex: employee.length };
  }, [canMenu, isVisible]);
}
