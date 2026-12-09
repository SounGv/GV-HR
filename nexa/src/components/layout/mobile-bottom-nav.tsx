"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NavIcon } from "@/components/shared/nav-icon";
import type { NavIconKey, PhoneIconKey } from "@/config/nav-icon-art";
import { useAuth } from "@/features/auth/auth-context";
import { useLeave } from "@/features/leave/hooks";
import { useOvertime } from "@/features/overtime/hooks";
import { useAttendanceCorrections } from "@/features/attendance-correction/hooks";
import { useMyPendingAppraisalTasks } from "@/features/appraisal-round/hooks";
import { cn } from "@/lib/utils";

/**
 * 5-slot flat tab bar for phones (Favpo style: white bar on the screen edge, a blue line over the active tab) — hidden on md+. Three role-variant
 * tab sets per the redesign spec (Employee / Manager / HR), sharing the
 * same live-badge data sources — only which tabs carry which counts (and
 * which pages the middle 3 slots point at) changes per role:
 *   Employee: หน้าหลัก · ปฏิทิน · คำขอ · ประเมิน · โปรไฟล์
 *   Manager:  หน้าหลัก · ทีมของฉัน · อนุมัติ · ประเมิน · โปรไฟล์
 *   HR:       หน้าหลัก · พนักงาน · คำขอ · รายงาน · โปรไฟล์
 * "โปรไฟล์" links straight to /profile — the mobile profile page already
 * has security, notifications, and logout on it (see MobileProfileView), so
 * routing through the account drawer first was just an extra tap for no
 * extra reach. AI Assistant is intentionally never a tab — it's reached
 * from the "ภาพรวม" nav group / floating launcher on desktop, and isn't
 * part of the mobile tab bar for any role per the redesign spec.
 */
/** The tabs this account sees (by role) and whether a tab is the current page. Shared with the page header, which hides its back arrow on a tab. */
export function useMobileTabs() {
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  const { can, canAny } = useAuth();

  const canApproveLeave = canAny(["leave:approve", "leave:manage"]);
  const canApproveOt = canAny(["overtime:approve", "overtime:manage"]);
  const canApproveCorrection = canAny(["attendance:approve", "attendance:manage"]);
  const canApprove = canApproveLeave || canApproveOt || canApproveCorrection;
  const leavePendingQ = useLeave("team", "PENDING", { enabled: canApproveLeave });
  const otPendingQ = useOvertime("team", "PENDING", { enabled: canApproveOt });
  const correctionPendingQ = useAttendanceCorrections("team", "PENDING", {
    enabled: canApproveCorrection,
  });
  const pendingCount =
    (leavePendingQ.data?.data.length ?? 0) +
    (otPendingQ.data?.data.length ?? 0) +
    (correctionPendingQ.data?.data.length ?? 0);

  const pendingReviewCount = useMyPendingAppraisalTasks().items.length;
  // Appraisal tasks/results are the live system; permission follows the same menu tiles (notification:read).
  const canReview = can("notification:read") || pendingReviewCount > 0;
  // With work waiting, the tab opens the to-do list; otherwise my published appraisal results (not the legacy /performance hub).
  const reviewHref = pendingReviewCount > 0 ? "/appraisal/tasks" : "/appraisal/my-results";

  // Same operational definition of "Manager" already used for the pending-
  // approval badge above (can approve leave/OT) — no separate role concept.
  const isHrTier = can("employee:update");
  const isManagerTier = !isHrTier && canApprove;

  const isActive = (href: string) => {
    const [path, query] = href.split("?");
    const onPath = pathname === path || pathname.startsWith(`${path}/`);
    // The approvals tab lights up only on the queue, not while the person looks at their own requests (same page, other view).
    if (onPath && query?.includes("view=approvals")) return view === "approvals";
    return onPath;
  };

  // Pages that belong to a tab without sitting under its path: the report pages light the "รายงาน" tab, so the person keeps their place.
  // Only the bar uses this; the page header keeps `isActive` so a report page still shows its back arrow.
  const TAB_ALSO: Record<string, string[]> = { "/reports": ["/appraisal/report", "/benefits/report"] };
  const isLit = (href: string) => {
    if (isActive(href)) return true;
    const path = href.split("?")[0] ?? href;
    return (TAB_ALSO[path] ?? []).some((p) => pathname === p || pathname.startsWith(`${p}/`));
  };

  // The unread count lives on the bell in each page header; the profile tab carries none, so the same number is not shown twice.
  const profileTab = { href: "/profile", label: "โปรไฟล์", iconKey: "profile" as const, show: true, badge: 0 };

  const tabs = isHrTier
    ? [
        { href: "/dashboard", label: "หน้าหลัก", iconKey: "home" as const, show: true, badge: 0 },
        {
          href: "/employees",
          label: "พนักงาน",
          iconKey: "people" as const,
          show: can("employee:read"),
          badge: 0,
        },
        {
          href: "/requests?view=approvals",
          label: "คำขอ",
          iconKey: "approvals" as const,
          show: can("leave:read") || can("overtime:read"),
          badge: pendingCount,
        },
        { href: "/reports", label: "รายงาน", iconKey: "report" as const, show: can("report:read"), badge: 0 },
        profileTab,
      ]
    : isManagerTier
      ? [
          { href: "/dashboard", label: "หน้าหลัก", iconKey: "home" as const, show: true, badge: 0 },
          {
            href: "/employees",
            label: "ทีมของฉัน",
            iconKey: "people" as const,
            show: can("employee:read"),
            badge: 0,
          },
          {
            href: "/requests?view=approvals",
            label: "อนุมัติ",
            iconKey: "approvals" as const,
            show: can("leave:read") || can("overtime:read"),
            badge: pendingCount,
          },
          {
            href: reviewHref,
            label: "ประเมิน",
            iconKey: "evaluation" as const,
            show: canReview,
            badge: pendingReviewCount,
          },
          profileTab,
        ]
      : [
          { href: "/dashboard", label: "หน้าหลัก", iconKey: "home" as const, show: true, badge: 0 },
          {
            href: "/calendar",
            label: "ปฏิทิน",
            iconKey: "orgCalendar" as const,
            show: can("calendar:read"),
            badge: 0,
          },
          {
            href: "/requests",
            label: "คำขอ",
            iconKey: "approvals" as const,
            show: can("leave:read") || can("overtime:read"),
            badge: 0,
          },
          {
            href: reviewHref,
            label: "ประเมิน",
            iconKey: "evaluation" as const,
            show: canReview,
            badge: pendingReviewCount,
          },
          profileTab,
        ];

  const visibleTabs = tabs.filter((t) => t.show);
  return { visibleTabs, isActive, isLit };
}

export function MobileBottomNav() {
  const { visibleTabs, isLit } = useMobileTabs();
  const activeIndex = visibleTabs.findIndex((t) => isLit(t.href));
  const count = visibleTabs.length;

  return (
    <>
      <nav
        data-slot="mobile-bottom-nav"
        aria-label="เมนูลัด"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--lg-edge)] bg-[var(--lg-glass-strong)] pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="relative grid h-[64px] items-stretch" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
          {visibleTabs.map((t, i) => (
            <NavTab
              key={t.href}
              href={t.href}
              label={t.label}
              iconKey={t.iconKey}
              active={i === activeIndex}
              badge={t.badge}
            />
          ))}
        </div>
      </nav>
    </>
  );
}

/** One tab: the menu's outline icon on a soft capsule when it is the current page (mock-tabs-menu.html), the label under it. */
function NavTab({
  href,
  label,
  iconKey,
  active,
  badge,
}: {
  href: string;
  label: string;
  iconKey: PhoneIconKey | NavIconKey;
  active: boolean;
  badge: number;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative z-10 flex h-full flex-col items-center justify-center gap-0.5 transition-transform active:scale-[0.96]",
        active ? "font-bold text-[#0d47a1] dark:text-[#90caf9]" : "text-muted-foreground",
      )}
    >
      <span className="relative">
        <span className={cn("flex h-8 w-14 items-center justify-center rounded-full transition-colors", active ? "bg-[#dcebfa] dark:bg-[#1b3b60]" : "bg-transparent")}>
          <NavIcon iconKey={iconKey} className="size-6" />
        </span>
        {badge > 0 && (
          <span className="bg-badge text-badge-foreground ring-card absolute -top-1 right-0 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold ring-2">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>
      <span className="text-[12px] whitespace-nowrap">{label}</span>
    </Link>
  );
}
