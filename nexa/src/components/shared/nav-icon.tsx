import { navIconArt, navIconArtByKey, type NavIconKey, type PhoneIconKey } from "@/config/nav-icon-art";
import { cn } from "@/lib/utils";

/**
 * The small outline icon of the menus (16px by default, an outline in the current text colour): in front of a side-menu entry, on a
 * phone menu row or tile, in the tab rows and the phone tab bar. Give it a link (`href`) and it finds the icon of that page, or name
 * the icon (`iconKey`) where the place is not a page. An entry the set does not know gets nothing, so a new menu item without an
 * icon still shows as plain text. The art is a fixed string from `nav-icon-art.ts`, not user input.
 */
export function NavIcon({ href, iconKey, className }: { href?: string; iconKey?: PhoneIconKey | NavIconKey; className?: string }) {
  const art = iconKey ? navIconArtByKey(iconKey) : href ? navIconArt(href) : null;
  if (!art) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={cn("gv-nav-ico size-4 shrink-0", className)}
      dangerouslySetInnerHTML={{ __html: art }}
    />
  );
}
