"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { NavIcon } from "@/components/shared/nav-icon";
import { PageHeader } from "@/components/shared/page-header";
import { navGroupsFor } from "@/config/navigation";
import { navIconArt } from "@/config/nav-icon-art";
import { useAuth } from "@/features/auth/auth-context";

/**
 * The desktop "บริการ" page: every menu entry the account may open, in the groups and the words of the side menu (one source,
 * config/navigation.ts), with a search box. It used to be nine hand-picked tiles stretched over the whole screen that matched
 * neither the side menu nor the phone page. The phone page is MobileServicesView.
 */
export function ServicesGridView() {
  const { can, singleBranch } = useAuth();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const groups = useMemo(
    () =>
      navGroupsFor(singleBranch).map((g) => ({
        label: g.label,
        items: g.items.filter((i) => !i.featured && !i.isLogout && can(i.permission) && (!q || i.label.toLowerCase().includes(q))),
      })).filter((g) => g.items.length > 0),
    [can, q, singleBranch],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title="บริการ" description="ทางลัดไปทุกเมนู จัดหมวดเดียวกับเมนูด้านข้าง" />

      <label className="flex h-11 max-w-md items-center gap-2 rounded-md border border-input bg-card px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ค้นหาเมนู เช่น ลา, OT, กะ"
          aria-label="ค้นหาเมนู"
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>

      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">ไม่พบเมนูที่ตรงกับคำค้น ลองพิมพ์คำสั้นลง</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => (
            <section key={g.label} className="overflow-hidden rounded-lg border border-border bg-card" aria-label={g.label}>
              <h2 className="flex items-baseline justify-between border-b border-border px-4 py-3 text-[15px] font-semibold text-foreground">
                {g.label}
                <span className="text-xs font-normal text-muted-foreground tabular-nums">{g.items.length} เมนู</span>
              </h2>
              <ul>
                {g.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="flex min-h-11 items-center gap-3 px-4 py-2 text-sm leading-snug text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ring)]"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-primary/10 text-primary">
                        {navIconArt(item.href) ? <NavIcon href={item.href} className="size-5" /> : <item.icon className="size-4" />}
                      </span>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
