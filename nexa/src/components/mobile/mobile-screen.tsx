"use client";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { MobileHeader } from "./mobile-header";

export function MobileScreen({
  title,
  backHref,
  preferHistory,
  onBack,
  headerTrailing,
  footer,
  children,
  className,
  contentClassName,
}: {
  title: React.ReactNode;
  backHref?: string;
  preferHistory?: boolean;
  onBack?: () => void;
  headerTrailing?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div className={cn("gv-m gv-lg-bg flex min-h-full flex-col", className)}>
      <MobileHeader title={title} backHref={backHref} preferHistory={preferHistory} onBack={onBack} trailing={headerTrailing} />
      {/* Scrolls on its own below the header, so sticky rows inside stick at its top (see stickyTabsRow). */}
      <div className={cn("flex-1 overflow-y-auto [--gv-sticky-top:0px]", contentClassName)}>{children}</div>
      {footer}
    </div>
  );
}

/**
 * Mounts children only on phone width. While the breakpoint is unknown, renders
 * nothing so the desktop twin is not running hooks in a CSS-hidden tree.
 */
export function MobileOnly({ children, className }: { children: React.ReactNode; className?: string }) {
  const isMobile = useIsMobile();
  if (isMobile !== true) return null;
  return <div className={className}>{children}</div>;
}

/**
 * Mounts children only on computer width. Same unknown-breakpoint gap as MobileOnly.
 */
export function DesktopOnly({ children, className }: { children: React.ReactNode; className?: string }) {
  const isMobile = useIsMobile();
  if (isMobile !== false) return null;
  return <div className={className}>{children}</div>;
}
