"use client";

import { createContext, useCallback, useContext, useMemo } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";
import { clearAppBadge } from "@/lib/app-badge";
import { can as rbacCan } from "@/lib/auth/rbac";
import type { CurrentUser } from "@/lib/auth/current-user";

interface AuthContextValue {
  user: CurrentUser;
  can: (permission: string) => boolean;
  canAny: (permissions: string[]) => boolean;
  logout: () => Promise<void>;
  /** The company has at most one branch: hide the word สาขา and every branch choice (lib/branch-mode.ts). */
  singleBranch: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Seeded with the server-resolved user so there is no auth flash on load. */
export function AuthProvider({
  user,
  singleBranch = false,
  children,
}: {
  user: CurrentUser;
  /** Counted once by the app layout (isSingleBranchCompany). Left out = show branches as before. */
  singleBranch?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();

  const can = useCallback((permission: string) => rbacCan(user.permissions, permission), [user]);
  const canAny = useCallback(
    (permissions: string[]) => permissions.some((p) => rbacCan(user.permissions, p)),
    [user],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      clearAppBadge();
      router.replace("/login");
      router.refresh();
    }
  }, [router]);

  const value = useMemo(() => ({ user, can, canAny, logout, singleBranch }), [user, can, canAny, logout, singleBranch]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
