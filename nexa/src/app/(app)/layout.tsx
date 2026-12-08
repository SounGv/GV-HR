import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isSingleBranchCompany } from "@/lib/branch-mode-server";
import { AuthProvider } from "@/features/auth/auth-context";
import { AppShell } from "@/components/layout/app-shell";
import { NavTrailTracker } from "@/components/mobile/nav-trail-tracker";
import { AppBadgeSync } from "@/components/pwa/app-badge-sync";

/**
 * Authenticated shell. Server-side session gate (defense in depth beyond
 * middleware) then seeds the client AuthProvider with the resolved user.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // One count per full page load: the side menu, forms and lists hide branches while the company has only one.
  const singleBranch = await isSingleBranchCompany(user.companyId);

  return (
    <AuthProvider user={user} singleBranch={singleBranch}>
      <NavTrailTracker />
      <AppBadgeSync />
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
