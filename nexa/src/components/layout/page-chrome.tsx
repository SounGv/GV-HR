"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "@/hooks/use-mobile";

export type Crumb = { label: string; href?: string };

/** What a page tells the top band about itself. */
export interface Chrome {
  title?: React.ReactNode;
  description?: string;
  /** Facts about the thing the page is about ("1001 · ลาป่วย"), drawn after the title. Detail pages only. */
  subtitle?: string;
  /** Drawn before the title: the picture of the person the page is about. */
  leading?: React.ReactNode;
  crumbs?: Crumb[];
  status?: React.ReactNode;
}

/**
 * Page headers no longer draw a title block of their own on a computer: the page's title, path and buttons go up into the
 * band at the top of the screen (see section-band.tsx), so the work area starts higher and nothing is repeated.
 *
 * Three contexts on purpose: the writer (stable, so a header never re-renders because the band changed), the band's
 * read side, and the element the buttons are drawn into.
 *
 * The band is hidden on a phone, so a phone has its own element for the buttons: a row under the screen's header
 * (MobilePageActions in mobile-content-wrapper.tsx). Without it, buttons such as สร้างรอบประเมิน or บันทึกข้อมูลบริษัท
 * existed only on a computer (live check 4 Dec 2026).
 */
type Setter = (chrome: Chrome | null) => void;
type SlotSetter = (el: HTMLElement | null) => void;
const SetChrome = createContext<Setter | null>(null);
const ReadChrome = createContext<Chrome | null>(null);
const Slot = createContext<HTMLElement | null>(null);
const SetSlot = createContext<SlotSetter | null>(null);
const MobileSlot = createContext<HTMLElement | null>(null);
const SetMobileSlot = createContext<SlotSetter | null>(null);

export function PageChromeProvider({ children }: { children: React.ReactNode }) {
  const [chrome, setChromeState] = useState<Chrome | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [mobileSlot, setMobileSlot] = useState<HTMLElement | null>(null);
  const setChrome = useRef<Setter>((c) => setChromeState(c)).current;
  return (
    <SetChrome.Provider value={setChrome}>
      <SetSlot.Provider value={setSlot}>
        <SetMobileSlot.Provider value={setMobileSlot}>
          <ReadChrome.Provider value={chrome}>
            <Slot.Provider value={slot}>
              <MobileSlot.Provider value={mobileSlot}>{children}</MobileSlot.Provider>
            </Slot.Provider>
          </ReadChrome.Provider>
        </SetMobileSlot.Provider>
      </SetSlot.Provider>
    </SetChrome.Provider>
  );
}

/** For the band: what the current page published. */
export const usePublishedChrome = () => useContext(ReadChrome);
/** For the band: the ref callback of the element that receives the page's buttons. */
export const useSlotSetter = () => useContext(SetSlot);
/** For the phone screen: the ref callback of the row under the header that receives the page's buttons. */
export const useMobileSlotSetter = () => useContext(SetMobileSlot);

/**
 * Where a page's buttons go: the band on a computer, the row under the header on a phone. `desktopOnly` is for a page that
 * already draws its own copy of the buttons on a phone, so they are not shown twice.
 */
function useActionTarget(desktopOnly: boolean): HTMLElement | null {
  const isMobile = useIsMobile();
  const slot = useContext(Slot);
  const mobileSlot = useContext(MobileSlot);
  if (isMobile !== true) return slot;
  return desktopOnly ? null : mobileSlot;
}

/**
 * Rendered by PageHeader and PageHeaderBar. Publishes the title, path and status, and draws `actions` into the band.
 * Also keeps a title for printing (the band is not printed). Draws nothing else.
 */
export function PageChromePublisher({ title, description, subtitle, leading, crumbs, status, actions }: Chrome & { actions?: React.ReactNode }) {
  const set = useContext(SetChrome);
  const slot = useActionTarget(false);
  // Client pages pass a new breadcrumb array on every render; compare by content so an unchanged path does not re-publish
  // (and re-draw the whole band) each time, for example on every keystroke in a form.
  const crumbsKey = JSON.stringify(crumbs ?? null);
  const stableCrumbs = useMemo(() => (JSON.parse(crumbsKey) as Crumb[] | null) ?? undefined, [crumbsKey]);

  // Leaving the page clears what it published.
  useEffect(() => () => set?.(null), [set]);
  // Publishes again whenever the page's header changes (a header drawn by a client page may pass new objects each render;
  // that only re-draws the band, never this component, because the writer context is stable).
  useEffect(() => {
    set?.({ title, description, subtitle, leading, crumbs: stableCrumbs, status });
  }, [set, title, description, subtitle, leading, stableCrumbs, status]);

  return (
    <>
      <p className="hidden text-xl font-bold print:block">{title}</p>
      {actions && slot ? createPortal(actions, slot) : null}
    </>
  );
}

/**
 * Draws its children in the band at the top of the screen (next to the group's tabs), or on a phone in the row under the
 * header, for buttons that belong to the page but are created deep inside a view rather than in the page header. Draws
 * nothing on a screen with neither (a phone screen that has its own layout). `desktopOnly`: see useActionTarget.
 */
export function PageActions({ children, desktopOnly = false }: { children: React.ReactNode; desktopOnly?: boolean }) {
  const slot = useActionTarget(desktopOnly);
  return slot ? createPortal(children, slot) : null;
}
