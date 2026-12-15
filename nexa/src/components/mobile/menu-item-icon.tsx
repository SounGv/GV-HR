import { NavIcon } from "@/components/shared/nav-icon";
import { navIconArt } from "@/config/nav-icon-art";
import type { MobileMenuItem } from "@/config/mobile-menu";

/**
 * The picture of a phone-menu item: the blue outline icon of its page (the same one the computer menu uses), so every phone list looks
 * alike. Only an item the icon set does not know falls back to its own illustrated icon.
 */
export function MenuItemIcon({ item, className = "size-6" }: { item: MobileMenuItem; className?: string }) {
  return navIconArt(item.href) ? <NavIcon href={item.href} className={className} /> : <item.icon size={24} />;
}
