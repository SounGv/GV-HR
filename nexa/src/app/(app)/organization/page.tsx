import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth/page-guard";
import { PageHeader } from "@/components/shared/page-header";
import { OrganizationView } from "@/features/organization/organization-view";

type Props = { searchParams: Promise<{ tab?: string }> };

/** The page carries the name of the menu that opened it: ผังองค์กร (?tab=chart) or แผนกและตำแหน่ง (the other tabs). */
function titleOf(tab: string | undefined): string {
  return tab === "chart" ? "ผังองค์กร" : "แผนกและตำแหน่ง";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: titleOf(tab) };
}

export default async function OrganizationPage({ searchParams }: Props) {
  await requirePagePermission("employee:read");
  const { tab } = await searchParams;

  return (
    <div className="space-y-6">
      <PageHeader title={titleOf(tab)} description="จัดการฝ่าย แผนกย่อย ตำแหน่ง และระดับพนักงานขององค์กร" />
      <OrganizationView />
    </div>
  );
}
