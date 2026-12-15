"use client";

import { useCallback, useMemo } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { useAiAccess } from "@/features/ai/hooks";
import {
  MOBILE_EMPLOYEE_GROUPS,
  MOBILE_HR_GROUPS,
  type MobileMenuGroup,
} from "@/config/mobile-menu";
import { phoneMenuSections } from "@/config/mobile-menu-more";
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
  /** The role groups (งานของฉัน, หัวหน้าและทีม, งานบุคคล, การเงิน, ตั้งค่าระบบ) the account has at least one ticked permission item in. */
  groups: MobileMenuGroup[];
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
    return { groups: filterGroups(phoneMenuSections(MOBILE_EMPLOYEE_GROUPS, MOBILE_HR_GROUPS), canMenu, isVisible) };
  }, [canMenu, isVisible]);
}
