"use client";

import { roleLabel as roleName } from "@/lib/role-label";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { FormPageShell } from "@/components/shared/form-page-shell";
import type { FormFooterAction } from "@/components/shared/form-footer";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { loginIdentifier, displayName } from "@/lib/format";
import { useAuth } from "@/features/auth/auth-context";
import { useRoles, useSetUserRoles } from "./hooks";
import type { AdminUser } from "./types";

const FORM_ID = "user-roles-form";
const LIST_HREF = "/admin?tab=users";

export function UserRolesFormPage({ user }: { user: AdminUser }) {
  const router = useRouter();
  const { data: rolesData } = useRoles();
  const roles = rolesData?.data ?? [];
  const setMut = useSetUserRoles();
  const [selected, setSelected] = useState<Set<string>>(new Set(user.roleIds));
  // Nobody is signed out after a role change (D10): the menus follow when the access token refreshes from the database.
  const isSelf = useAuth().user.id === user.id;

  async function onSubmit() {
    try {
      await setMut.mutateAsync({ id: user.id, roleIds: [...selected] });
      toast.success(
        isSelf
          ? "บันทึกบทบาทแล้ว เมนูใหม่จะขึ้นเองภายในไม่กี่นาที หรือออกจากระบบแล้วเข้าใหม่"
          : "บันทึกบทบาทแล้ว เมนูใหม่จะขึ้นเองภายในไม่กี่นาที หรือให้คนนี้ออกจากระบบแล้วเข้าใหม่",
      );
      router.push(LIST_HREF);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกบทบาท"));
    }
  }

  const actions: FormFooterAction[] = [{ label: "บันทึก", primary: true }];
  const name = user.employee ? displayName(user.employee) : loginIdentifier(user);

  return (
    <FormPageShell
      wide
      breadcrumbs={[{ label: "ผู้ดูแลระบบ", href: LIST_HREF }, { label: `บทบาทของ ${name}` }]}
      backHref={LIST_HREF}
      title="แก้ไขบทบาทผู้ใช้"
      description={name}
      formId={FORM_ID}
      pending={setMut.isPending}
      onCancel={() => router.push(LIST_HREF)}
      actions={actions}
    >
      <form
        id={FORM_ID}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="max-w-md space-y-2"
      >
        <p className="text-sm text-muted-foreground">
          {isSelf
            ? "กดบันทึกแล้ว เมนูตามบทบาทใหม่จะขึ้นเองภายในไม่กี่นาที ถ้าอยากเห็นทันที ให้ออกจากระบบแล้วเข้าใหม่"
            : "กดบันทึกแล้ว เมนูตามบทบาทใหม่จะขึ้นเองภายในไม่กี่นาที ถ้าคนนี้อยากเห็นทันที ให้ออกจากระบบแล้วเข้าใหม่"}
        </p>
        {roles.map((r) => (
          <label key={r.id} className="flex items-center gap-2 rounded-lg border border-border p-2.5 text-sm">
            <Checkbox
              checked={selected.has(r.id)}
              onCheckedChange={(c) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (c === true) next.add(r.id);
                  else next.delete(r.id);
                  return next;
                })
              }
            />
            <span className="flex-1">
              <span className="font-medium">{roleName(r.name)}</span>
              {r.description && <span className="ml-1 text-xs text-muted-foreground">· {r.description}</span>}
            </span>
          </label>
        ))}
      </form>
    </FormPageShell>
  );
}
