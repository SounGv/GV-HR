"use client";

import { useMemo } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/auth-context";
import { MOBILE_EMPLOYEE_GROUPS, MOBILE_HR_GROUPS } from "@/config/mobile-menu";
import { phoneMenuSections } from "@/config/mobile-menu-more";
import { MenuItemIcon } from "../menu-item-icon";
import { MobileScreen } from "../mobile-screen";
import { useMenuVisibility } from "../use-menu-visibility";
import { MobileModuleCard } from "../mobile-ui";

/**
 * One menu row that is itself the switch: the whole row (64px high) is the tap target, the state is
 * written out ("แสดง" / "ซ่อน") and drawn as a tick on the thumb, so it never depends on colour alone.
 * The off track used to be the pale border grey (1.3:1 on a white card) and almost vanished.
 */
function MenuToggleRow({
  label,
  icon,
  checked,
  onChange,
}: {
  label: string;
  icon: React.ReactNode;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="flex min-h-16 w-full items-center gap-3 px-3.5 py-2 text-left transition-colors active:bg-muted"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/10 text-primary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-snug font-semibold text-foreground">{label}</span>
        <span className="block text-sm text-muted-foreground">{checked ? "แสดงที่หน้าหลัก" : "ซ่อนจากหน้าหลัก"}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative h-8 w-14 shrink-0 rounded-full border-2 transition-colors",
          checked ? "border-bar bg-primary" : "border-[color:var(--field-border)] bg-card",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 flex size-6 items-center justify-center rounded-full transition-[left]",
            checked ? "left-[26px] bg-card text-primary" : "left-0.5 bg-[color:var(--field-border)]",
          )}
        >
          {checked && <Check className="size-4" strokeWidth={3} />}
        </span>
      </span>
    </button>
  );
}

/**
 * Home-menu tile visibility is a mobile-only concern (no desktop equivalent
 * to fall back to), so it stays a bespoke screen — but backed by the real
 * menu registry and persisted per-browser instead of a disconnected fake
 * toggle list. Every other GV One mobile module now renders the real
 * desktop page via the auto-shell fallback — see mobile-module-registry.ts.
 */
export function MobileMenuSettingsModule() {
  const { can } = useAuth();
  const { isVisible, setItemVisible } = useMenuVisibility();

  const items = useMemo(
    () => phoneMenuSections(MOBILE_EMPLOYEE_GROUPS, MOBILE_HR_GROUPS).flatMap((group) => group.items).filter((item) => item.id !== "menusettings" && can(item.permission)),
    [can],
  );

  return (
    <MobileScreen title="ตั้งค่าเมนูของฉัน" backHref="/services" contentClassName="flex flex-col p-0">
      <div className="p-3.5">
        <p className="mb-2.5 px-1 text-sm text-muted-foreground">
          เลือกเมนูที่จะแสดงในหน้าหลักของบัญชีนี้ ปิดเมนูที่ไม่ได้ใช้เพื่อให้หน้าหลักดูง่ายขึ้น ค่าที่เลือกบันทึกไว้ในเครื่องนี้
        </p>
        <MobileModuleCard className="divide-y divide-border p-0">
          {items.map((item) => {
            const on = isVisible(item.id);
            return (
              <MenuToggleRow
                key={item.id}
                label={item.label}
                icon={<MenuItemIcon item={item} />}
                checked={on}
                onChange={() => setItemVisible(item.id, !on)}
              />
            );
          })}
        </MobileModuleCard>
      </div>
    </MobileScreen>
  );
}
