"use client";

import { useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useIsMobile } from "@/hooks/use-mobile";
import { resolveMobileModule } from "@/config/mobile-module-registry";
import { isMobileCustomPath, resolveMobileRoute } from "@/config/mobile-routes";
import { useMobileSlotSetter, usePublishedChrome } from "@/components/layout/page-chrome";
import { MobileScreen } from "./mobile-screen";

/**
 * The phone's place for what a computer shows in the top band: the page's status (a detail page's รออนุมัติ chip) and its
 * buttons (สร้างรอบประเมิน, อนุมัติ, บันทึกข้อมูลบริษัท ...), which pages draw with PageActions or PageHeaderBar.
 * The row takes no room when the page has neither.
 */
function MobilePageActions() {
  const setSlot = useMobileSlotSetter();
  const status = usePublishedChrome()?.status;
  return (
    <>
      {status ? <div className="flex flex-wrap items-center gap-2">{status}</div> : null}
      <div ref={setSlot ?? undefined} className="flex flex-wrap items-center justify-end gap-2 empty:hidden" />
    </>
  );
}

/**
 * Wraps authenticated page content on phones.
 *
 * 1. Dedicated GV One mockup module (if registered)
 * 2. Page-owned mobile layout (MOBILE_CUSTOM_PATHS)
 * 3. Auto shell with route title for everything else
 */
export function MobileContentWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();

  const ModuleView = useMemo(
    () => resolveMobileModule(pathname, searchParams),
    [pathname, searchParams],
  );

  const meta = useMemo(
    () => resolveMobileRoute(pathname, searchParams),
    [pathname, searchParams],
  );

  // Unknown until matchMedia: render nothing so we do not flash the desktop tree on a phone.
  if (isMobile === undefined) return null;

  if (isMobile === false) {
    return <>{children}</>;
  }

  if (ModuleView) {
    return <ModuleView />;
  }

  // /leave has its own phone layout, except the all-staff overview, which is plain page content and needs the shell (title and back arrow).
  const leaveOverview = pathname === "/leave" && searchParams.get("view") === "overview";
  if (isMobileCustomPath(pathname) && !leaveOverview) {
    return <>{children}</>;
  }

  return (
    <MobileScreen
      title={meta.title}
      backHref={meta.backHref}
      preferHistory={meta.preferHistory}
      contentClassName="mobile-module-body space-y-4 p-4 pb-36"
    >
      <MobilePageActions />
      {children}
    </MobileScreen>
  );
}
