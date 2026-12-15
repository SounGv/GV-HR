"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Clock3, Globe, MoreHorizontal, Share, Smartphone, SquarePlus, Zap } from "lucide-react";
import { toast } from "sonner";

import { installKind, iosOutsideSafari, type InstallKind } from "@/components/pwa/install-kind";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Invites phone visitors to put GV One on the home screen (mock approved 17 Nov 2026). The cases differ by browser (install-kind.ts):
 *  - Android Chrome: the browser tells us the app is installable (`beforeinstallprompt`), and the button opens its own install dialog.
 *  - iPhone Safari: a page cannot start the install, so the sheet lists the three taps (share, add to home screen, add).
 *  - iPhone Chrome (iOS 16.4+): the same idea from Chrome's own share button, plus the "open as web app" switch it needs.
 *  - Other iPhone browsers: the Safari steps, with a button that copies the link to open in Safari.
 *  - Inside LINE, Facebook and similar apps: installing is impossible there, so the sheet says how to open the link in the browser.
 * It shows only on the sign-in and home pages, only on phones, never from an installed icon, and waits after "later" or "never".
 * There is no service worker behind the installed icon (see PwaRegister), so it is a full-screen shortcut, not an offline app.
 */

const STORAGE_KEY = "gv-install-prompt";
const LATER_DAYS = 7;
const SHOW_ON = new Set(["/login", "/dashboard"]);
/** A page's own "put it on the home screen" button asks for the sheet with this event (see InstallButton). */
const OPEN_EVENT = "gv-install-open";
/** The sheet is made for phones: its backdrop and panel carry `md:hidden`, which is this width. */
const WIDE_SCREEN = "(min-width: 768px)";

type Kind = InstallKind;

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readState(): "never" | number | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { never?: boolean; until?: number };
    if (v.never) return "never";
    return typeof v.until === "number" ? v.until : null;
  } catch {
    return null;
  }
}

function writeState(value: { never: true } | { until: number }): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* private mode: the sheet may come back next visit, which is acceptable */
  }
}

/** Which sheet suits this browser; null when nothing should be offered (desktop, installed, or unknown). */
function detectKind(hasInstallEvent: boolean): Kind | null {
  if (typeof navigator === "undefined") return null;
  return installKind({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    hasInstallEvent,
  });
}

export function InstallPrompt() {
  const pathname = usePathname();
  const [kind, setKind] = useState<Kind | null>(null);
  const [open, setOpen] = useState(false);
  const installEvent = useRef<InstallEvent | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [eventReady, setEventReady] = useState(false);
  // Opened by the person tapping a button, so it ignores the page list and the "later" wait, and closing it writes nothing.
  const manual = useRef(false);

  // The browser fires this once it decides the app can be installed, usually before the page finishes loading.
  useEffect(() => {
    const onReady = (e: Event) => {
      e.preventDefault();
      installEvent.current = e as InstallEvent;
      setEventReady(true);
    };
    const onInstalled = () => {
      manual.current = false;
      writeState({ never: true });
      setOpen(false);
    };
    // A button asked for the sheet (InstallButton): show it whatever the page, even when "later" or "never" was chosen before.
    const onAsk = () => {
      const k = detectKind(installEvent.current !== null);
      if (!k || window.matchMedia(WIDE_SCREEN).matches) return;
      manual.current = true;
      setKind(k);
      setOpen(true);
    };
    window.addEventListener("beforeinstallprompt", onReady);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener(OPEN_EVENT, onAsk);
    return () => {
      window.removeEventListener("beforeinstallprompt", onReady);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener(OPEN_EVENT, onAsk);
    };
  }, []);

  useEffect(() => {
    if (!SHOW_ON.has(pathname)) {
      if (!manual.current) setOpen(false);
      return;
    }
    const state = readState();
    if (state === "never" || (typeof state === "number" && state > Date.now())) return;
    let timer: number | undefined;
    const tryOpen = () => {
      const k = detectKind(eventReady);
      if (!k) return;
      // Never cover a field the person is typing into; try again a moment after they leave it.
      const el = document.activeElement;
      // Nor over a full-screen flow such as the check-in camera.
      if (document.querySelector("[data-gv-fullscreen]") || (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))) {
        timer = window.setTimeout(tryOpen, 1500);
        return;
      }
      setKind(k);
      setOpen(true);
    };
    timer = window.setTimeout(tryOpen, 2500);
    return () => window.clearTimeout(timer);
  }, [pathname, eventReady]);

  const later = useCallback(() => {
    if (!manual.current) writeState({ until: Date.now() + LATER_DAYS * 86_400_000 });
    manual.current = false;
    setOpen(false);
  }, []);
  const never = useCallback(() => {
    manual.current = false;
    writeState({ never: true });
    setOpen(false);
  }, []);

  async function install() {
    const ev = installEvent.current;
    if (!ev) return;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    installEvent.current = null;
    if (outcome === "accepted") never();
    else later();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/login`);
      toast.success("คัดลอกลิงก์แล้ว นำไปวางในเบราว์เซอร์ได้เลย");
    } catch {
      toast.error(
        kind === "inapp"
          ? "คัดลอกไม่ได้ ให้แตะ ⋯ แล้วเลือกเปิดในเบราว์เซอร์แทน"
          : "คัดลอกไม่ได้ ให้กดค้างที่ช่องที่อยู่เว็บเพื่อคัดลอก แล้วไปวางใน Safari",
      );
    }
  }

  // While the sheet is open: the page behind does not scroll, Escape means "later", and Tab stays inside the sheet.
  useEffect(() => {
    // From 768px up the sheet is not drawn (md:hidden), so there is nothing to hold the page behind.
    if (!open || window.matchMedia(WIDE_SCREEN).matches) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        later();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>("button, [href], input, textarea, select");
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, later]);

  if (!open || !kind) return null;
  // The Safari steps seen from another iPhone browser (old Chrome, Firefox, Edge): the page must move to Safari first.
  const needsSafari = kind === "ios" && iosOutsideSafari(navigator.userAgent);
  const isIosKind = kind === "ios" || kind === "ios-chrome";

  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-[65] bg-black/35 md:hidden" onClick={later} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gv-install-title"
        className="gv-lg fixed inset-x-2.5 bottom-[calc(10px+env(safe-area-inset-bottom))] z-[70] rounded-lg px-5 pt-2.5 pb-5 md:hidden"
      >
        <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-[var(--lg-field)]/50" />
        <div className="flex items-center gap-3.5">
          <span className="gv-lg-tile flex size-[60px] shrink-0 items-center justify-center overflow-hidden rounded-lg">
            <Logo size={44} className="h-auto w-11" />
          </span>
          <div className="min-w-0">
            <h2 id="gv-install-title" className="text-xl leading-snug font-bold text-foreground">
              {kind === "inapp" ? "เปิดในเบราว์เซอร์ก่อน" : isIosKind ? "เพิ่ม GV One ลงหน้าจอโฮม" : "ติดตั้ง GV One ไว้บนหน้าจอ"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {kind === "inapp"
                ? "หน้านี้เปิดอยู่ในแอปอื่น จึงติดตั้งจากตรงนี้ไม่ได้"
                : kind === "ios-chrome"
                  ? "ทำใน Chrome ได้เลย ตามนี้"
                  : needsSafari
                    ? "ทำใน Safari ง่ายที่สุด คัดลอกลิงก์ไปเปิดใน Safari แล้วทำตามนี้"
                    : kind === "ios"
                      ? "iPhone ต้องทำเองใน Safari ตามนี้"
                      : window.location.host}
            </p>
          </div>
        </div>

        {kind === "android" && (
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            <Perk icon={Zap} text="เปิดได้ในแตะเดียว" />
            <Perk icon={Smartphone} text="เต็มจอเหมือนแอป" />
            <Perk icon={Clock3} text="ลงเวลาได้เร็วขึ้น" />
          </div>
        )}

        {kind === "ios" && (
          <ol className="mt-3.5 grid gap-2">
            <Step n={1} icon={Share}>
              แตะปุ่ม <b>แชร์</b> ที่แถบด้านล่าง (ถ้าไม่เห็น แตะ <b>⋯</b> ก่อน)
            </Step>
            <Step n={2} icon={SquarePlus}>
              เลือก <b>เพิ่มไปยังหน้าจอโฮม</b>
            </Step>
            <Step n={3} icon={Check}>
              แตะ <b>เพิ่ม</b> มุมขวาบน
            </Step>
          </ol>
        )}

        {kind === "ios-chrome" && (
          <ol className="mt-3.5 grid gap-2">
            <Step n={1} icon={Share}>
              แตะปุ่ม <b>แชร์</b> ท้ายช่องที่อยู่เว็บ
            </Step>
            <Step n={2} icon={SquarePlus}>
              เลือก <b>เพิ่มไปยังหน้าจอโฮม</b>
            </Step>
            <Step n={3} icon={Check}>
              เปิดสวิตช์ <b>เปิดเป็นแอปหน้าเว็บ</b> แล้วแตะ <b>เพิ่ม</b>
            </Step>
          </ol>
        )}

        {kind === "android-manual" && (
          <ol className="mt-3.5 grid gap-2">
            <Step n={1} icon={MoreHorizontal}>
              แตะเมนู <b>⋮</b> มุมขวาบนของเบราว์เซอร์
            </Step>
            <Step n={2} icon={SquarePlus}>
              เลือก <b>ติดตั้งแอป</b> หรือ <b>เพิ่มไปยังหน้าจอหลัก</b>
            </Step>
            <Step n={3} icon={Check}>
              ยืนยัน แล้วไอคอนจะขึ้นที่หน้าจอ
            </Step>
          </ol>
        )}

        {kind === "inapp" && (
          <ol className="mt-3.5 grid gap-2">
            <Step n={1} icon={MoreHorizontal}>
              แตะ <b>⋯</b> มุมขวาบนของแอปที่เปิดอยู่
            </Step>
            <Step n={2} icon={Globe}>
              เลือก <b>เปิดในเบราว์เซอร์</b>
            </Step>
            <Step n={3} icon={Check}>
              จะเห็นขั้นตอนติดตั้งอีกครั้งในเบราว์เซอร์
            </Step>
          </ol>
        )}

        <div className="mt-3.5 grid gap-1.5">
          {kind === "android" ? (
            <PrimaryButton onClick={install}>ติดตั้ง</PrimaryButton>
          ) : kind === "inapp" || needsSafari ? (
            <PrimaryButton onClick={copyLink}>คัดลอกลิงก์</PrimaryButton>
          ) : (
            <PrimaryButton onClick={later}>เข้าใจแล้ว</PrimaryButton>
          )}
          {kind === "android" || kind === "inapp" || needsSafari ? (
            <TextButton onClick={later}>ไว้ทีหลัง</TextButton>
          ) : (
            <TextButton onClick={never}>ไม่ต้องเตือนอีก</TextButton>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * A button that opens the same sheet on request, for a page that cannot let the sheet pop up by itself (a screen showing a
 * one-time password must not be covered). Shown only on a phone that has not installed the app; nothing on a computer.
 */
export function InstallButton({ className }: { className?: string }) {
  const [kind, setKind] = useState<Kind | null>(null);
  useEffect(() => {
    setKind(detectKind(false));
  }, []);
  if (!kind) return null;
  return (
    <Button type="button" variant="outline" size="lg" className={cn("md:hidden", className)} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      <Smartphone className="size-5" aria-hidden="true" />
      {kind === "ios" || kind === "ios-chrome" ? "เพิ่ม GV One ลงหน้าจอโฮม" : "ติดตั้ง GV One ไว้บนหน้าจอ"}
    </Button>
  );
}

function Perk({ icon: Icon, text }: { icon: typeof Zap; text: string }) {
  return (
    <span className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-semibold text-accent-foreground">
      <Icon className="size-4" aria-hidden="true" /> {text}
    </span>
  );
}

function Step({ n, icon: Icon, children }: { n: number; icon: typeof Zap; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-[var(--lg-edge)] bg-[var(--lg-glass-strong)] px-3 py-2.5 text-sm text-foreground">
      <span className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{n}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="flex size-[38px] shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
    </li>
  );
}

function PrimaryButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      autoFocus
      className={cn(
        "h-[52px] rounded-full bg-[#1565c0] text-base font-bold text-white shadow-sm transition active:scale-[0.99] dark:text-[#06201d] dark:bg-[#42a5f5]",
        className,
      )}
      {...props}
    />
  );
}

function TextButton({ className, ...props }: React.ComponentProps<"button">) {
  return <button type="button" className={cn("min-h-11 rounded-full text-sm font-semibold text-muted-foreground", className)} {...props} />;
}
