"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { SortingState } from "@tanstack/react-table";
import { Plus, Download, Loader2, Search, ChevronLeft, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";

import { DataTable } from "@/components/shared/data-table";
import { PageActions } from "@/components/layout/page-chrome";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CharacterAvatar, characterFor } from "@/components/shared/character-avatar";
import { displayName, fullName } from "@/lib/format";
import { useIsMobile } from "@/hooks/use-mobile";
import { EmployeeStatusBadge } from "./status-badge";
import { AccountStateBadge, canMakeLink } from "./account-state";
import { InviteDialog } from "./invite-dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MultiSelectField, type MultiSelectOption } from "@/components/shared/multi-select-field";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { toCsv, downloadCsv } from "@/lib/csv";

import { fetchEmployees } from "./api";
import { getEmployeeColumns } from "./employee-columns";
import { useEmployees, useOrgOptions, useDeleteEmployee } from "./hooks";
import { EMPLOYEE_STATUSES, EMPLOYMENT_TYPES } from "./schema";
import { STATUS_LABEL, EMPLOYMENT_LABEL } from "./labels";
import { activeEmployeeFilters, type ActiveFilter } from "./active-filters";
import type { EmployeeListItem, EmployeeQuery, EmployeeStatus, EmploymentType } from "./types";

const EXPORT_COLUMNS = [
  { key: "employeeCode", label: "รหัสพนักงาน" },
  { key: "name", label: "ชื่อ-นามสกุล" },
  { key: "nickname", label: "ชื่อเล่น" },
  { key: "department", label: "แผนก" },
  { key: "position", label: "ตำแหน่ง" },
  { key: "branch", label: "สาขา" },
  { key: "employmentType", label: "ประเภทการจ้าง" },
  { key: "status", label: "สถานะ" },
  { key: "hireDate", label: "วันเริ่มงาน" },
  { key: "email", label: "อีเมล" },
  { key: "phone", label: "เบอร์โทร" },
];

/** Page through the full filtered result set (server caps pageSize at 100). */
async function fetchAllEmployees(query: EmployeeQuery): Promise<EmployeeListItem[]> {
  const first = await fetchEmployees({ ...query, page: 1, pageSize: 100 });
  const all = [...first.data];
  const totalPages = first.meta.totalPages;
  for (let page = 2; page <= totalPages; page++) {
    const next = await fetchEmployees({ ...query, page, pageSize: 100 });
    all.push(...next.data);
  }
  return all;
}

const PAGE_SIZE = 20;
const ALL = "ALL";

export interface EmployeeSummary {
  headcount: number;
  active: number;
  onLeave: number;
  newThisMonth: number;
}

/** @param summary Headline numbers, shown as one line in the filter row on a computer (phones have their own line above). */
export function EmployeeTable({ summary }: { summary?: EmployeeSummary } = {}) {
  const router = useRouter();
  // Render only the layout that fits, so avatars are not loaded twice.
  const isMobile = useIsMobile();
  const searchParams = useSearchParams();
  const { can, singleBranch } = useAuth();
  const canCreate = can("employee:create");
  const canEdit = can("employee:update");
  const canDelete = can("employee:delete");
  const canExport = can("employee:export");

  // Query state — employmentType can arrive pre-set via ?employmentType=
  // (e.g. the dashboard's "พนักงานรายวัน" quick-access tile links straight
  // into a filtered view instead of landing on the unfiltered list).
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // The home page's department rows open this list with ?departmentId=… (repeatable); anything that is not an id is ignored.
  const [departmentIds, setDepartmentIds] = useState<string[]>(() =>
    searchParams.getAll("departmentId").filter((v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)),
  );
  const [positionIds, setPositionIds] = useState<string[]>([]);
  // The home page counts people who work here now, so its links open the list on "ทำงานอยู่" (?status=ACTIVE) and the numbers match.
  const [status, setStatus] = useState<string>(() => {
    const v = searchParams.get("status");
    return v && (EMPLOYEE_STATUSES as readonly string[]).includes(v) ? v : ALL;
  });
  const [employmentType, setEmploymentType] = useState<string>(
    () => searchParams.get("employmentType") ?? ALL,
  );
  const [sorting, setSorting] = useState<SortingState>([{ id: "createdAt", desc: true }]);
  const [isExporting, setIsExporting] = useState(false);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const query = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      search: search.trim() || undefined,
      departmentId: departmentIds.length ? departmentIds : undefined,
      positionId: positionIds.length ? positionIds : undefined,
      status: status === ALL ? undefined : (status as EmployeeStatus),
      employmentType: employmentType === ALL ? undefined : (employmentType as EmploymentType),
      sortBy: sorting[0]?.id,
      sortDir: sorting[0] ? ((sorting[0].desc ? "desc" : "asc") as "asc" | "desc") : undefined,
    }),
    [page, search, departmentIds, positionIds, status, employmentType, sorting],
  );

  const { data, isLoading, isError, refetch, isFetching } = useEmployees(query);
  const { data: orgData } = useOrgOptions();
  const departmentOptions: MultiSelectOption[] = (orgData?.data.departments ?? []).map((d) => ({ value: d.id, label: d.name }));
  // With departments picked, the position list narrows to theirs (a position can also belong to no department, so those stay).
  const positionOptions: MultiSelectOption[] = (orgData?.data.positions ?? [])
    .filter((p) => departmentIds.length === 0 || !p.departmentId || departmentIds.includes(p.departmentId))
    .map((p) => ({ value: p.id, label: p.title }));
  const deleteMutation = useDeleteEmployee();

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<EmployeeListItem | null>(null);
  // Login-link dialog: the row it was opened for (null = closed).
  const [inviteTarget, setInviteTarget] = useState<EmployeeListItem | null>(null);

  const columns = useMemo(
    () =>
      getEmployeeColumns({
        onView: (row) => router.push(`/employees/${row.id}`),
        onEdit: (row) => router.push(`/employees/${row.id}/edit`),
        onDelete: (row) => setDeleteTarget(row),
        onInvite: (row) => setInviteTarget(row),
        canEdit,
        canDelete,
      }),
    [router, canEdit, canDelete],
  );

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success("ลบพนักงานแล้ว");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ลบพนักงาน"));
    }
  }

  async function handleExport() {
    setIsExporting(true);
    try {
      const rows = await fetchAllEmployees(query);
      const csv = toCsv(
        // One branch: the file has no สาขา column (lib/branch-mode.ts).
        singleBranch ? EXPORT_COLUMNS.filter((c) => c.key !== "branch") : EXPORT_COLUMNS,
        rows.map((e) => ({
          employeeCode: e.employeeCode,
          name: `${e.firstName} ${e.lastName}`,
          nickname: e.nickname ?? "",
          department: e.department?.name ?? "",
          position: e.position?.title ?? "",
          branch: e.branch?.name ?? "",
          employmentType: EMPLOYMENT_LABEL[e.employmentType],
          status: STATUS_LABEL[e.status],
          hireDate: e.hireDate ?? "",
          email: e.email ?? "",
          phone: e.phone ?? "",
        })),
      );
      downloadCsv(`employees-${new Date().toISOString().slice(0, 10)}.csv`, csv);
      toast.success(`ส่งออกพนักงาน ${rows.length} คนแล้ว`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ส่งออก"));
    } finally {
      setIsExporting(false);
    }
  }

  const statusSelect = (triggerClass: string) => (
    <Select
      value={status}
      onValueChange={(v) => {
        setStatus(v ?? ALL);
        setPage(1);
      }}
    >
      <SelectTrigger className={triggerClass} aria-label="สถานะ">
        <SelectValue placeholder="ทุกสถานะ" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value={ALL}>ทุกสถานะ</SelectItem>
        {EMPLOYEE_STATUSES.map((s) => (
          <SelectItem key={s} value={s}>
            {STATUS_LABEL[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const employmentSelect = (triggerClass: string) => (
    <Select
      value={employmentType}
      onValueChange={(v) => {
        setEmploymentType(v ?? ALL);
        setPage(1);
      }}
    >
      <SelectTrigger className={triggerClass} aria-label="ประเภทการจ้าง">
        <SelectValue placeholder="ทุกประเภทการจ้าง" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value={ALL}>ทุกประเภทการจ้าง</SelectItem>
        {EMPLOYMENT_TYPES.map((t) => (
          <SelectItem key={t} value={t}>
            {EMPLOYMENT_LABEL[t]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const departmentFilter = (className?: string) => (
    <MultiSelectField
      label="แผนก"
      placeholder="ทุกแผนก"
      options={departmentOptions}
      selected={departmentIds}
      onChange={(next) => {
        setDepartmentIds(next);
        // A picked position that the new departments no longer list would keep filtering without showing in the box.
        const allowed = new Set(
          (orgData?.data.positions ?? []).filter((p) => next.length === 0 || !p.departmentId || next.includes(p.departmentId)).map((p) => p.id),
        );
        setPositionIds((prev) => prev.filter((id) => allowed.has(id)));
        setPage(1);
      }}
      className={className}
    />
  );

  const positionFilter = (className?: string) => (
    <MultiSelectField
      label="ตำแหน่ง"
      placeholder="ทุกตำแหน่ง"
      options={positionOptions}
      selected={positionIds}
      onChange={(next) => {
        setPositionIds(next);
        setPage(1);
      }}
      className={className}
    />
  );

  const exportButton = (className?: string) =>
    canExport ? (
      <Button variant="outline" onClick={handleExport} disabled={isExporting} className={className}>
        {isExporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
        ส่งออก
      </Button>
    ) : null;

  const addButton = (className?: string) =>
    canCreate ? (
      <Button render={<Link href="/employees/new" />} className={className}>
        <Plus className="size-4" /> เพิ่มพนักงาน
      </Button>
    ) : null;

  // What narrows the list right now, as pills that each drop one filter. Uses the typed search (not the debounced one)
  // so the pill shows as soon as HR types.
  const activeFilters = activeEmployeeFilters({
    search: searchInput,
    departmentIds,
    positionIds,
    status: status === ALL ? null : status,
    employmentType: employmentType === ALL ? null : employmentType,
    departmentOptions,
    positionOptions: (orgData?.data.positions ?? []).map((p) => ({ value: p.id, label: p.title })),
    statusLabel: (v) => STATUS_LABEL[v as EmployeeStatus] ?? v,
    employmentLabel: (v) => EMPLOYMENT_LABEL[v as EmploymentType] ?? v,
  });
  const filtersOn = activeFilters.length > 0;

  function clearFilter(f: ActiveFilter) {
    if (f.kind === "search") {
      setSearchInput("");
      setSearch("");
    } else if (f.kind === "department") setDepartmentIds((prev) => prev.filter((id) => id !== f.id));
    else if (f.kind === "position") setPositionIds((prev) => prev.filter((id) => id !== f.id));
    else if (f.kind === "status") setStatus(ALL);
    else setEmploymentType(ALL);
    setPage(1);
  }

  function clearAllFilters() {
    setSearchInput("");
    setSearch("");
    setDepartmentIds([]);
    setPositionIds([]);
    setStatus(ALL);
    setEmploymentType(ALL);
    setPage(1);
  }

  const filterPills = filtersOn ? (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="ตัวกรองที่ใช้อยู่">
      {activeFilters.map((f) => (
        <span
          key={f.kind === "department" || f.kind === "position" ? `${f.kind}-${f.id}` : f.kind}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted py-0.5 pr-0.5 pl-3 text-sm text-foreground"
        >
          <span className="truncate">{f.label}</span>
          <button
            type="button"
            onClick={() => clearFilter(f)}
            aria-label={`เอาออก ${f.label}`}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground md:size-7"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </span>
      ))}
      {activeFilters.length > 1 && (
        <Button variant="ghost" size="sm" className="h-11 text-primary md:h-8" onClick={clearAllFilters}>
          ล้างตัวกรองทั้งหมด
        </Button>
      )}
    </div>
  ) : null;

  // On a computer the two buttons sit in the band at the top of the screen, beside the group's tabs.
  const filters = (
    <>
      {departmentFilter()}
      {positionFilter()}
      {statusSelect("min-w-[160px] w-auto max-w-[320px]")}
      {employmentSelect("min-w-[160px] w-auto max-w-[320px]")}
      {summary && (
        <dl className="ml-2 hidden items-baseline gap-4 text-sm whitespace-nowrap text-muted-foreground lg:flex">
          {[
            ["ทั้งหมด", summary.headcount],
            ["ปฏิบัติงาน", summary.active],
            ["สถานะลางาน", summary.onLeave],
            ["เข้าใหม่เดือนนี้", summary.newThisMonth],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-1">
              <dt>{label}</dt>
              <dd className="font-semibold text-foreground tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {/* Phones draw these two in the list itself (below), so the band copy is for a computer only. */}
      <PageActions desktopOnly>
        {exportButton()}
        {addButton()}
      </PageActions>
    </>
  );

  const total = data?.meta.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const items = data?.data ?? [];

  return (
    <>
      {isMobile === false && (
      <div>
      {filterPills && <div className="mb-3">{filterPills}</div>}
      <DataTable
        columns={columns}
        data={data?.data ?? []}
        loading={isLoading}
        error={isError}
        onRetry={() => refetch()}
        page={page}
        pageSize={PAGE_SIZE}
        total={data?.meta.total ?? 0}
        onPageChange={setPage}
        search={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="ค้นหาชื่อ, รหัส, อีเมล…"
        sorting={sorting}
        onSortingChange={setSorting}
        toolbar={filters}
        onRowClick={(row) => router.push(`/employees/${row.id}`)}
        emptyTitle={filtersOn ? "ไม่พบพนักงานที่ตรงกับคำค้นหรือตัวกรอง" : "ยังไม่มีพนักงาน"}
        emptyDescription={
          filtersOn ? "ลองเปลี่ยนคำค้น หรือกด x ที่ตัวกรองด้านบนเพื่อเอาออก" : canCreate ? "กด เพิ่มพนักงาน ด้านบนเพื่อเริ่ม" : "ยังไม่มีพนักงานในระบบ"
        }
      />
      </div>
      )}

      {/* Phones: one card per person instead of a wide table. Same query,
          filters and permissions as the table above. */}
      {isMobile === true && (
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ค้นหาชื่อ, รหัส, อีเมล…"
            aria-label="ค้นหาพนักงาน"
            className="h-11 pl-9"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {departmentFilter("col-span-2")}
          {positionFilter("col-span-2")}
          {statusSelect("h-11 w-full")}
          {employmentSelect("h-11 w-full")}
        </div>

        {filterPills}

        {(canCreate || canExport) && (
          <div className="flex gap-2">
            {addButton("h-11 flex-1")}
            {exportButton("h-11")}
          </div>
        )}

        {isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : isLoading ? (
          <TableLoadingState rows={5} />
        ) : items.length === 0 ? (
          <EmptyState
            title="ไม่พบพนักงาน"
            description={filtersOn ? "ลองเปลี่ยนคำค้น หรือกด x ที่ตัวกรองด้านบนเพื่อเอาออก" : canCreate ? "ยังไม่มีพนักงานในระบบ กด เพิ่มพนักงาน ด้านบนเพื่อเริ่ม" : "ยังไม่มีพนักงานในระบบ"}
          />
        ) : (
          <>
            <p className="px-1 text-sm text-muted-foreground">
              พบ {total.toLocaleString("th-TH")} คน · หน้า {page} จาก {totalPages}
            </p>
            <ul className="space-y-2">
              {items.map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/employees/${e.id}`}
                    className="gv-lg-card flex items-center gap-3 p-3.5 active:bg-muted"
                  >
                    <Avatar className="size-12 shrink-0">
                      {e.avatarUrl && <AvatarImage src={e.avatarUrl} alt="" />}
                      <AvatarFallback className="bg-transparent p-0">
                        <CharacterAvatar character={characterFor({ gender: e.gender ?? null })} seed={e.id} className="size-full" />
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold break-words text-foreground">
                        {fullName(e.firstName, e.lastName)}
                        {e.nickname && <span className="font-medium text-muted-foreground"> ({e.nickname})</span>}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {e.employeeCode} · {e.department?.name ?? "ไม่มีแผนก"}
                      </p>
                      {e.position?.title && <p className="text-sm text-muted-foreground">{e.position.title}</p>}
                    </div>
                    <div className="shrink-0 self-start">
                      <EmployeeStatusBadge status={e.status} />
                    </div>
                  </Link>
                  {e.account && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
                      <AccountStateBadge account={e.account} />
                      {canEdit && canMakeLink(e.account) && (
                        <Button
                          variant="outline"
                          className="h-11"
                          aria-label={`คัดลอกลิงก์ตั้งรหัสผ่านครั้งแรกของ ${fullName(e.firstName, e.lastName)}`}
                          onClick={() => setInviteTarget(e)}
                        >
                          คัดลอกลิงก์
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>

            {totalPages > 1 && (
              <nav aria-label="เปลี่ยนหน้า" className="flex items-center justify-between gap-3 pt-1">
                <Button variant="outline" className="h-11 flex-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="size-4" /> ก่อนหน้า
                </Button>
                <Button
                  variant="outline"
                  className="h-11 flex-1"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  ถัดไป <ChevronRight className="size-4" />
                </Button>
              </nav>
            )}
          </>
        )}
      </div>
      )}

      {/* subtle background-refetch hint */}
      {isFetching && !isLoading && (
        <div className="pointer-events-none fixed right-4 bottom-[calc(var(--gv-tabbar)+env(safe-area-inset-bottom))] rounded-sm md:bottom-4 bg-primary px-3 py-1 text-xs text-primary-foreground opacity-80">
          กำลังอัปเดต…
        </div>
      )}

      {canEdit && (
        <InviteDialog
          open={!!inviteTarget}
          onOpenChange={(open) => !open && setInviteTarget(null)}
          employee={
            inviteTarget
              ? {
                  id: inviteTarget.id,
                  name: displayName(inviteTarget),
                  code: inviteTarget.employeeCode,
                  department: inviteTarget.department?.name ?? null,
                }
              : null
          }
          mode="regenerate"
          confirmFirst={inviteTarget?.account?.state === "PENDING"}
          onViewEmployee={(id) => {
            setInviteTarget(null);
            router.push(`/employees/${id}`);
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="ยืนยันการลบพนักงาน"
        description={
          deleteTarget
            ? `ต้องการลบ ${deleteTarget.firstName} ${deleteTarget.lastName} (${deleteTarget.employeeCode}) ใช่หรือไม่? ระบบจะซ่อนข้อมูลของคนนี้ออกจากรายชื่อ`
            : undefined
        }
        destructive
        confirmLabel="ลบ"
        loading={deleteMutation.isPending}
        onConfirm={confirmDelete}
      />
    </>
  );
}
