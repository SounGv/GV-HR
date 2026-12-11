"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AiChatPanel } from "@/features/ai/floating-ai-launcher";
import { AiPanelProvider } from "@/features/ai/ai-panel-context";
import { MobileContentWrapper } from "@/components/mobile/mobile-content-wrapper";
import { AppBadgeSync } from "@/components/pwa/app-badge-sync";
import { AppSidebar } from "./app-sidebar";
import { SectionBand } from "./section-band";
import { PageChromeProvider } from "./page-chrome";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { ProfileDrawer } from "./profile-drawer";
import { ProfileDrawerProvider } from "./profile-drawer-context";

const WIDE_QUERY = "(min-width: 1280px)";
const NAV_PREF_KEY = "gv-nav-open";

/** The saved choice for a wide screen; open when nothing is saved or the browser blocks storage. */
function readNavPref(): boolean {
  try {
    return window.localStorage.getItem(NAV_PREF_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeNavPref(open: boolean) {
  try {
    window.localStorage.setItem(NAV_PREF_KEY, open ? "1" : "0");
  } catch {
    // Storage blocked (private window): the menu still works, it just forgets the choice.
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  // The side menu is controlled from here (see below): docked and remembered on wide screens, over the page on narrow ones.
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // null until the browser says how wide it is, so the server and the first paint agree (menu closed).
  const [wide, setWide] = useState<boolean | null>(null);

  // Wide screens: the menu is docked beside the page, open by default, and stays as the person left it (button in the top bar).
  // Narrower screens: it is hidden and opens over the page with a dark backdrop, closing when they pick a page (like Favpo).
  useEffect(() => {
    const query = window.matchMedia(WIDE_QUERY);
    const apply = () => {
      setWide(query.matches);
      setSidebarOpen(query.matches ? readNavPref() : false);
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (wide === false) setSidebarOpen(false);
  }, [pathname, wide]);

  const changeSidebarOpen = (open: boolean) => {
    setSidebarOpen(open);
    if (wide) writeNavPref(open);
  };

  return (
    <ProfileDrawerProvider>
      <AiPanelProvider>
        <PageChromeProvider>
        <SidebarProvider open={sidebarOpen} onOpenChange={changeSidebarOpen}>
          <AppBadgeSync />
          <AppSidebar overlay={wide !== true} />
          {/* Installed on iPhone the app is drawn under the status bar (black-translucent +
              viewport-fit=cover), so the clock needs a coloured strip behind it and the page
              starts below it. env() is 0 everywhere else, so nothing changes off iOS. */}
          <div
            aria-hidden="true"
            className="fixed inset-x-0 top-0 z-[60] h-[env(safe-area-inset-top)] bg-[#0d47a1] dark:bg-[#0a2f6b]"
          />
          <SidebarInset className="bg-background pt-[env(safe-area-inset-top)]">
            {/* The wrapper itself sticks: a sticky header inside a plain div scrolls away with it. One layer only:
                the band holds the menu button, the path, the group's tabs and the page's buttons (92px). */}
            <div className="hidden md:sticky md:top-[env(safe-area-inset-top)] md:z-30 md:block">
              <SectionBand />
            </div>
            <main className="gv-main min-w-0 flex-1 pb-36 md:space-y-6 md:px-6 md:pt-3 md:pb-6">
              <Suspense fallback={children}>
                <MobileContentWrapper>{children}</MobileContentWrapper>
              </Suspense>
            </main>
          </SidebarInset>
          <Suspense fallback={null}>
            <MobileBottomNav />
          </Suspense>
          <AiChatPanel />
        </SidebarProvider>
        </PageChromeProvider>
      </AiPanelProvider>
      <ProfileDrawer />
    </ProfileDrawerProvider>
  );
}
