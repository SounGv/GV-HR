"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Search, Users } from "lucide-react";

import { NavIcon } from "@/components/shared/nav-icon";
import { navIconArt } from "@/config/nav-icon-art";
import { MOBILE_FAVORITE_IDS, type MobileMenuGroup, type MobileMenuItem } from "@/config/mobile-menu";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

import { MobileHeader } from "./mobile-header";
import { useMobileMenuGroups } from "./use-mobile-menu-groups";

/**
 * The phone "บริการ" page (mock-services-menu.html): a search box, the eight most used items as big buttons, then every group folded
 * so the page is about one screen long instead of 27 equal tiles. Which items appear still depends only on the account's permissions
 * and on the items the person hid in "ตั้งค่าเมนูของฉัน". The groups of managers and HR sit under their own divider, as before.
 */

/** "เข้างาน / ออกงาน": keep the slash with the word before it, so a line break falls after it and never starts a line with "/". */
const tidy = (label: string) => label.replace(" / ", " / ");

function ItemIcon({ item, className }: { item: MobileMenuItem; className: string }) {
  return navIconArt(item.href) ? <NavIcon href={item.href} className={className} /> : <item.icon size={22} />;
}

function IconBox({ item, small }: { item: MobileMenuItem; small?: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-[10px] bg-primary/10 text-primary", small ? "size-8" : "size-9")}>
      <ItemIcon item={item} className="size-5" />
    </span>
  );
}

function Group({ group, open, onToggle, forced }: { group: MobileMenuGroup; open: boolean; onToggle: () => void; forced: boolean }) {
  const id = `svc-${group.title}`;
  const shown = forced || open;
  return (
    <section className="mt-2 overflow-hidden rounded-xl border border-border bg-card">
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={id}
        onClick={onToggle}
        className="flex min-h-[52px] w-full items-center gap-2.5 px-3.5 text-left text-base font-medium text-foreground"
      >
        {group.title}
        <span className="ml-auto rounded-full bg-muted px-2 text-xs text-muted-foreground tabular-nums">{group.items.length}</span>
        <ChevronRight className={cn("size-[18px] text-muted-foreground transition-transform", shown && "rotate-90")} aria-hidden="true" />
      </button>
      {shown && (
        <ul id={id}>
          {group.items.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="flex min-h-[52px] items-center gap-3 border-t border-border px-3.5 text-sm leading-snug text-foreground active:bg-muted">
                <IconBox item={item} small />
                <span>{tidy(item.label)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MobileServicesView({ title = "บริการ" }: { title?: string }) {
  const { can } = useAuth();
  const { groups, hrStartIndex } = useMobileMenuGroups();
  const [query, setQuery] = useState("");
  const [openTitles, setOpenTitles] = useState<Set<string>>(() => new Set());
  const q = query.trim().toLowerCase();

  const favorites = useMemo(() => {
    const byId = new Map(groups.flatMap((g) => g.items).map((i) => [i.id, i]));
    return MOBILE_FAVORITE_IDS.map((id) => byId.get(id)).filter((i): i is MobileMenuItem => !!i);
  }, [groups]);

  const matched = useMemo(
    () =>
      groups
        .map((g, index) => ({ group: { ...g, items: q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items }, index }))
        .filter(({ group }) => group.items.length > 0),
    [groups, q],
  );

  const toggle = (t: string) =>
    setOpenTitles((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  return (
    <div className="gv-m gv-lg-bg flex min-h-full flex-col">
      <MobileHeader title={title} backHref="/dashboard" />

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4">
        <label className="flex h-12 items-center gap-2 rounded-[10px] border border-border bg-card px-3 text-muted-foreground">
          <Search className="size-5 shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาเมนู เช่น ลา, OT, กะ"
            aria-label="ค้นหาเมนู"
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>

        {!q && favorites.length > 0 && (
          <>
            <h2 className="mt-4 mb-2 flex items-baseline justify-between text-base font-semibold text-foreground">
              ใช้บ่อย
              <span className="text-sm font-normal text-muted-foreground">{favorites.length} เมนู</span>
            </h2>
            <ul className="grid grid-cols-2 gap-2">
              {favorites.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className="flex min-h-14 items-center gap-2.5 rounded-xl border border-border bg-card px-3 text-sm font-medium leading-snug text-foreground transition active:scale-[0.97] active:bg-muted"
                  >
                    <IconBox item={item} />
                    <span className="[text-wrap:balance]">{tidy(item.label)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <h2 className="mt-4 text-base font-semibold text-foreground">เมนูทั้งหมด</h2>
          </>
        )}

        {matched.map(({ group, index }, i) => (
          <div key={group.title}>
            {!q && index === hrStartIndex && i > 0 && (
              <div className="mt-[18px] mb-1 flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Users className="size-3.5" aria-hidden="true" />
                สำหรับหัวหน้างาน / ฝ่ายบุคคล
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <Group group={group} open={openTitles.has(group.title)} forced={!!q} onToggle={() => toggle(group.title)} />
          </div>
        ))}

        {!q && can("admin:read") && (
          <p className="mt-4 rounded-xl border border-border bg-card p-3.5 text-sm leading-relaxed text-muted-foreground">
            หน้าที่ใช้บนคอมพิวเตอร์: สาขา ศูนย์ต้นทุน นำเข้าข้อมูล บันทึกการใช้งานและการนำเข้า และการเชื่อมต่อระบบ เปิดจากเมนูด้านข้างบนคอมพิวเตอร์
          </p>
        )}

        {q && matched.length === 0 && (
          <p className="mt-3 rounded-xl border border-dashed border-border bg-card p-4 text-center text-sm text-muted-foreground">ไม่พบเมนูที่ตรงกับคำค้น ลองพิมพ์คำสั้นลง</p>
        )}
      </div>
    </div>
  );
}
