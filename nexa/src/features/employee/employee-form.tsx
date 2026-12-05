"use client";

import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Camera, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getInitials, displayName } from "@/lib/format";
import { fileToSquareDataUrl } from "@/lib/image";
import { failText } from "@/lib/fail-text";
import { isSingleBranch, onlyBranchId } from "@/lib/branch-mode";
import {
  COMPENSATION_TYPES,
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  GENDERS,
  MARITAL,
} from "./schema";
import { COMPENSATION_LABEL, EMPLOYMENT_LABEL, GENDER_LABEL, MARITAL_LABEL, STATUS_LABEL } from "./labels";
import { employmentPayMismatch } from "./pay-consistency";
import { ApproverHint } from "./approver-state";
import type { EmployeeFormValues, OrgOptions } from "./types";

const NONE = "__none__";

const formSchema = z.object({
  employeeCode: z.string().trim().min(1, "ใส่รหัสพนักงาน"),
  firstName: z.string().trim().min(1, "ใส่ชื่อ"),
  lastName: z.string().trim().min(1, "ใส่นามสกุล"),
  firstNameEn: z.string().trim().optional(),
  lastNameEn: z.string().trim().optional(),
  nickname: z.string().trim().optional(),
  avatarUrl: z.string().optional(),
  email: z.union([z.string().email("อีเมลไม่ถูกต้อง"), z.literal("")]).optional(),
  phone: z.string().trim().optional(),
  gender: z.string().optional(),
  dateOfBirth: z.string().optional(),
  nationalId: z.string().trim().optional(),
  maritalStatus: z.string().optional(),
  branchId: z.string().optional(),
  departmentId: z.string().optional(),
  positionId: z.string().optional(),
  managerId: z.string().optional(),
  costCenterId: z.string().optional(),
  approvalDelegatedToHr: z.boolean().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  status: z.enum(EMPLOYEE_STATUSES),
  hireDate: z.string().optional(),
  probationEndDate: z.string().optional(),
  terminationDate: z.string().optional(),
  compensationType: z.enum(COMPENSATION_TYPES),
  baseSalary: z.string().optional(),
  dailyRate: z.string().optional(),
  hourlyRate: z.string().optional(),
  bankName: z.string().trim().optional(),
  bankAccountNo: z.string().trim().optional(),
  taxSpouseNoIncome: z.boolean().optional(),
  taxChildrenStandard: z.string().optional(),
  taxChildrenEnhanced: z.string().optional(),
  taxParentCareCount: z.string().optional(),
  taxLifeInsurance: z.string().optional(),
  taxHealthInsurance: z.string().optional(),
  addressLine: z.string().trim().optional(),
  district: z.string().trim().optional(),
  province: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
});

type FormSchema = z.infer<typeof formSchema>;

const EMPTY: FormSchema = {
  employeeCode: "",
  firstName: "",
  lastName: "",
  employmentType: "FULL_TIME",
  status: "ACTIVE",
  compensationType: "MONTHLY",
};

export function EmployeeForm({
  formId,
  employeeId,
  defaultValues,
  orgOptions,
  onSubmit,
}: {
  formId: string;
  /** Set when editing: that person is left out of the manager list (nobody reports to themself). */
  employeeId?: string;
  defaultValues?: Partial<EmployeeFormValues>;
  orgOptions?: OrgOptions;
  onSubmit: (values: EmployeeFormValues) => void;
}) {
  const form = useForm<FormSchema>({
    resolver: zodResolver(formSchema),
    defaultValues: { ...EMPTY, ...defaultValues },
  });
  const avatarRef = useRef<HTMLInputElement>(null);
  const avatarUrl = form.watch("avatarUrl");
  const firstName = form.watch("firstName");
  const lastName = form.watch("lastName");
  const compensationType = form.watch("compensationType");
  const status = form.watch("status");
  const payMismatch = employmentPayMismatch(form.watch("employmentType"), compensationType);
  const branchId = form.watch("branchId");
  const departmentId = form.watch("departmentId");
  // The chosen supervisor, for the "cannot approve" hint under the field (approverState is sent to HR only).
  const managerId = form.watch("managerId");
  const chosenManager = managerId && managerId !== NONE ? orgOptions?.managers.find((m) => m.id === managerId) : undefined;
  // Single-branch mode (lib/branch-mode.ts): with one branch or none there is nothing to choose, so the field is left out.
  // Hidden too until the options load, so a multi-branch company never sends a branch nobody could see.
  const hideBranch = !orgOptions || isSingleBranch(orgOptions.branches.length);
  // Branch → department → position is a real hierarchy (Department.branchId,
  // Position.departmentId) — narrow each picker by its parent instead of
  // always offering every department/position company-wide, which let HR
  // save inconsistent combinations (a department from a different branch,
  // a position under a different department). A department with no branch
  // (the department form has no branch field, so every one HR creates is like
  // this) belongs to every branch, and a position with no department to every
  // department: hiding them emptied the picker as soon as a branch was chosen.
  const departmentsInBranch = (orgOptions?.departments ?? []).filter(
    (d) => !branchId || branchId === NONE || !d.branchId || d.branchId === branchId,
  );
  const positionsInDepartment = (orgOptions?.positions ?? []).filter(
    (p) => !departmentId || departmentId === NONE || !p.departmentId || p.departmentId === departmentId,
  );
  // If the branch changes out from under an already-picked department (or
  // the department out from under an already-picked position), that child
  // selection is now inconsistent — clear it rather than silently keep an
  // org placement that no longer makes sense together. Guarded to only fire
  // on an actual branchId *change*, never on mount/data-load — an existing
  // employee's pre-existing (possibly already-inconsistent) placement must
  // never get silently wiped just because org options finished loading.
  const prevBranchId = useRef(branchId);
  useEffect(() => {
    if (prevBranchId.current === branchId) return;
    prevBranchId.current = branchId;
    const currentDept = form.getValues("departmentId");
    if (currentDept && currentDept !== NONE && !departmentsInBranch.some((d) => d.id === currentDept)) {
      form.setValue("departmentId", NONE);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, orgOptions?.departments]);
  const prevDepartmentId = useRef(departmentId);
  useEffect(() => {
    if (prevDepartmentId.current === departmentId) return;
    prevDepartmentId.current = departmentId;
    const currentPos = form.getValues("positionId");
    if (currentPos && currentPos !== NONE && !positionsInDepartment.some((p) => p.id === currentPos)) {
      form.setValue("positionId", NONE);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [departmentId, orgOptions?.positions]);

  // New employee: prefill the suggested next code (in the company's own
  // scheme, see next-code.ts) once it loads. Editing an existing employee never overwrites their real code.
  useEffect(() => {
    if (!defaultValues?.employeeCode && orgOptions?.nextEmployeeCode && !form.getValues("employeeCode")) {
      form.setValue("employeeCode", orgOptions.nextEmployeeCode);
    }
  }, [defaultValues?.employeeCode, orgOptions?.nextEmployeeCode, form]);

  async function onPickAvatar(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("เลือกไฟล์รูปภาพ");
    try {
      const dataUrl = await fileToSquareDataUrl(file, 256);
      if (dataUrl.length > 3_000_000) return toast.error("รูปใหญ่เกินไป เลือกรูปที่เล็กกว่านี้");
      form.setValue("avatarUrl", dataUrl, { shouldDirty: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : failText("ใส่รูป"));
    }
  }

  function submit(values: FormSchema) {
    // The "none" sentinel goes out as null: on edit that clears the stored value (undefined would be dropped
    // from the JSON and leave the old one); create treats null as "not set".
    const cleaned = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, v === NONE ? null : v]),
    ) as unknown as EmployeeFormValues;
    if (hideBranch) {
      // No สาขา field on screen: a new employee gets the only branch (the same clock-in area as everyone else);
      // an edit sends no branchId at all, so the stored branch (or none, for people never linked) stays as it is.
      if (employeeId) delete cleaned.branchId;
      else cleaned.branchId = onlyBranchId(orgOptions?.branches) ?? undefined;
    }
    onSubmit(cleaned);
  }

  return (
    <Form {...form}>
      <form id={formId} onSubmit={form.handleSubmit(submit)} className="gv-favpo-form max-w-3xl">
        <div className="space-y-8">
          <section aria-labelledby="emp-personal" className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
            <h3 id="emp-personal" className="text-base font-medium">ข้อมูลส่วนตัว</h3>
            <div className="mb-4 flex items-center gap-4">
              <div className="relative">
                <Avatar className="size-16">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
                  <AvatarFallback className="bg-primary/10 text-base text-primary">
                    {getInitials(firstName, lastName)}
                  </AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  onClick={() => avatarRef.current?.click()}
                  className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow ring-2 ring-card transition hover:opacity-90"
                  aria-label="เปลี่ยนรูปพนักงาน"
                >
                  <Camera className="size-3.5" />
                </button>
                <input
                  ref={avatarRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    onPickAvatar(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
              <p className="text-sm text-muted-foreground">รูปพนักงาน กดไอคอนกล้องเพื่อเปลี่ยน</p>
            </div>
            <FieldGrid>
              <TextField form={form} name="employeeCode" label="รหัสพนักงาน *" />
              <TextField form={form} name="nickname" label="ชื่อเล่น" />
              <TextField form={form} name="firstName" label="ชื่อ *" />
              <TextField form={form} name="lastName" label="นามสกุล *" />
              <TextField form={form} name="firstNameEn" label="ชื่อ (EN)" />
              <TextField form={form} name="lastNameEn" label="นามสกุล (EN)" />
              <SelectField form={form} name="gender" label="เพศ" placeholder="เลือกเพศ"
                options={GENDERS.map((g) => ({ value: g, label: GENDER_LABEL[g] }))} clearable />
              <SelectField form={form} name="maritalStatus" label="สถานภาพ" placeholder="เลือกสถานภาพ"
                options={MARITAL.map((m) => ({ value: m, label: MARITAL_LABEL[m] }))} clearable />
              <DateField form={form} name="dateOfBirth" label="วันเกิด" />
              <TextField form={form} name="nationalId" label="เลขบัตรประชาชน" />
              <TextField form={form} name="email" label="อีเมล" type="email" />
              <TextField form={form} name="phone" label="เบอร์โทร" />
            </FieldGrid>
          </section>

          <section aria-labelledby="emp-employment" className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
            <h3 id="emp-employment" className="text-base font-medium">การจ้างงาน</h3>
            <FieldGrid>
              {!hideBranch && (
                <SelectField form={form} name="branchId" label="สาขา" placeholder="เลือกสาขา" clearable
                  options={(orgOptions?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))} />
              )}
              <SelectField form={form} name="departmentId" label="แผนก" placeholder="เลือกแผนก" clearable
                options={departmentsInBranch.map((d) => ({ value: d.id, label: d.name }))} />
              <SelectField form={form} name="positionId" label="ตำแหน่ง" placeholder="เลือกตำแหน่ง" clearable
                options={positionsInDepartment.map((p) => ({ value: p.id, label: p.title }))} />
              <SelectField form={form} name="managerId" label="หัวหน้างาน" placeholder="เลือกหัวหน้างาน" clearable
                options={(orgOptions?.managers ?? []).filter((m) => m.id !== employeeId).map((m) => ({
                  value: m.id,
                  label: `${displayName(m)} · ${m.employeeCode}`,
                }))}
                hint={chosenManager && <ApproverHint state={chosenManager.approverState} name={chosenManager.firstName} />} />
              <SelectField form={form} name="costCenterId" label="ศูนย์ต้นทุน" placeholder="เลือกศูนย์ต้นทุน" clearable
                options={(orgOptions?.costCenters ?? []).map((c) => ({ value: c.id, label: c.name }))} />
              <SelectField form={form} name="employmentType" label="ประเภทการจ้าง"
                options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_LABEL[t] }))} />
              <SelectField form={form} name="status" label="สถานะ"
                options={EMPLOYEE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
              <DateField form={form} name="hireDate" label="วันเริ่มงาน" />
              <DateField form={form} name="probationEndDate" label="สิ้นสุดทดลองงาน" />
              {(status === "RESIGNED" || status === "TERMINATED") && (
                <DateField form={form} name="terminationDate" label="วันสุดท้ายของการทำงาน" />
              )}
            </FieldGrid>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium text-foreground">ให้ฝ่ายบุคคลอนุมัติแทน</p>
                <p className="text-sm text-muted-foreground">
                  เปิดที่หัวหน้า คำขอลา OT และขอแก้เวลาของลูกทีมจะแจ้งเตือนไปที่ฝ่ายบุคคลแทนหัวหน้าคนนี้ ผังองค์กรและการประเมินไม่เปลี่ยน
                </p>
              </div>
              <FormField
                control={form.control}
                name="approvalDelegatedToHr"
                render={({ field }) => (
                  <Switch aria-label="ให้ฝ่ายบุคคลอนุมัติแทน" checked={!!field.value} onCheckedChange={field.onChange} />
                )}
              />
            </div>
            <PayMismatchNote message={payMismatch} />
          </section>

          <section aria-labelledby="emp-payroll" className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
            <h3 id="emp-payroll" className="text-base font-medium">เงินเดือนและบัญชี</h3>
            <FieldGrid>
              <SelectField form={form} name="compensationType" label="ประเภทค่าจ้าง"
                options={COMPENSATION_TYPES.map((t) => ({ value: t, label: COMPENSATION_LABEL[t] }))} />
              {compensationType === "DAILY" ? (
                <TextField form={form} name="dailyRate" label="ค่าจ้างต่อวัน (บาท)" type="number" />
              ) : compensationType === "HOURLY" ? (
                <TextField form={form} name="hourlyRate" label="ค่าจ้างต่อชั่วโมง (บาท)" type="number" />
              ) : (
                <TextField form={form} name="baseSalary" label="เงินเดือนพื้นฐาน (บาท)" type="number" />
              )}
              <TextField form={form} name="bankName" label="ธนาคาร" />
              <TextField form={form} name="bankAccountNo" label="เลขที่บัญชี" />
            </FieldGrid>
            <PayMismatchNote message={payMismatch} />
          </section>

          <section aria-labelledby="emp-tax" className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
            <h3 id="emp-tax" className="text-base font-medium">ลดหย่อนภาษี</h3>
            <p className="mb-4 text-sm text-muted-foreground">
              ใช้คำนวณภาษีหัก ณ ที่จ่ายรายเดือนให้ตรงกับสถานการณ์จริงของพนักงานแต่ละคน ไม่กรอกจะถือว่าไม่มีค่าลดหย่อนส่วนนี้
            </p>
            <div className="mb-4 flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium text-foreground">คู่สมรสไม่มีเงินได้</p>
                <p className="text-xs text-muted-foreground">ลดหย่อน 60,000 บาท/ปี</p>
              </div>
              <FormField
                control={form.control}
                name="taxSpouseNoIncome"
                render={({ field }) => (
                  <Switch aria-label="คู่สมรสไม่มีเงินได้" checked={!!field.value} onCheckedChange={field.onChange} />
                )}
              />
            </div>
            <FieldGrid>
              <TextField form={form} name="taxChildrenStandard" label="จำนวนบุตร (ลดหย่อนคนละ 30,000)" type="number" />
              <TextField form={form} name="taxChildrenEnhanced" label="บุตรคนที่ 2+ เกิดปี 2561 ขึ้นไป (คนละ 60,000)" type="number" />
              <TextField form={form} name="taxParentCareCount" label="อุปการะบิดามารดา (คนละ 30,000 สูงสุด 4 คน)" type="number" />
              <TextField form={form} name="taxLifeInsurance" label="เบี้ยประกันชีวิต/ปี (บาท)" type="number" />
              <TextField form={form} name="taxHealthInsurance" label="เบี้ยประกันสุขภาพ/ปี (บาท)" type="number" />
            </FieldGrid>
          </section>

          <section aria-labelledby="emp-address" className="space-y-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
            <h3 id="emp-address" className="text-base font-medium">ที่อยู่</h3>
            <FieldGrid>
              <TextField form={form} name="addressLine" label="ที่อยู่" className="sm:col-span-2" />
              <TextField form={form} name="district" label="อำเภอ/เขต" />
              <TextField form={form} name="province" label="จังหวัด" />
              <TextField form={form} name="postalCode" label="รหัสไปรษณีย์" />
            </FieldGrid>
          </section>
        </div>
      </form>
    </Form>
  );
}

/* ── Layout + field helpers ─────────────────────────────────── */

/** Shown on both the work and the payroll tab while ประเภทการจ้าง and ประเภทค่าจ้าง disagree. */
function PayMismatchNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm leading-relaxed text-foreground">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-4">{children}</div>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyForm = ReturnType<typeof useForm<any>>;

function TextField({
  form,
  name,
  label,
  type = "text",
  className,
}: {
  form: AnyForm;
  name: keyof FormSchema;
  label: string;
  type?: string;
  className?: string;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input type={type} {...field} value={field.value ?? ""} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function DateField({
  form,
  name,
  label,
}: {
  form: AnyForm;
  name: keyof FormSchema;
  label: string;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input type="date" {...field} value={field.value ?? ""} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function SelectField({
  form,
  name,
  label,
  options,
  placeholder,
  clearable,
  hint,
}: {
  form: AnyForm;
  name: keyof FormSchema;
  label: string;
  options: { value: string; label: string }[];
  placeholder?: string;
  clearable?: boolean;
  /** Shown under the field, e.g. a warning about the chosen value that does not block saving. */
  hint?: React.ReactNode;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            value={field.value || ""}
            onValueChange={field.onChange}
            items={[
              ...(clearable ? [{ value: NONE, label: "ไม่ระบุ" }] : []),
              ...options,
            ]}
          >
            <FormControl>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={placeholder ?? "เลือก"} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {clearable && <SelectItem value={NONE}>ไม่ระบุ</SelectItem>}
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
          {hint}
        </FormItem>
      )}
    />
  );
}
