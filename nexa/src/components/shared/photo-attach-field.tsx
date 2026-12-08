"use client";

import { useRef, useState } from "react";
import { Upload, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { failText } from "@/lib/fail-text";
import { compressImageToDataUrl } from "@/lib/compress-image";

/**
 * Controlled photo-attach control: picks an image from camera or gallery,
 * shrinks it in the browser until it fits the data-URL cap, and hands back a
 * JPEG data URL. Same compressor as leave/document attachments. `value` may
 * also be a plain https URL; either renders fine in an `<img>`.
 *
 * Do not set `capture` on the file input — that forces the camera on many
 * phones and blocks picking an existing receipt from the gallery.
 */
export function PhotoAttachField({
  value,
  onChange,
  maxBytes = 3_000_000,
  label = "ถ่ายรูป / แนบรูป",
  disabled,
  className,
}: {
  value?: string | null;
  onChange: (dataUrl: string) => void;
  maxBytes?: number;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);

  async function onPick(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name)) {
      toast.error("เลือกไฟล์รูปภาพ");
      return;
    }
    setLoading(true);
    try {
      onChange(await compressImageToDataUrl(file, maxBytes));
    } catch (e) {
      toast.error(e instanceof Error && /[฀-๿]/.test(e.message) ? e.message : failText("แนบรูป"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex h-32 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted/40 p-2">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="ตัวอย่างรูป" className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-muted-foreground">ยังไม่มีรูป</span>
        )}
      </div>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            onPick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || loading}
          onClick={() => inputRef.current?.click()}
        >
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
          {value ? "เปลี่ยนรูป" : label}
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange("")}>
            <X className="size-3.5" /> ลบ
          </Button>
        )}
      </div>
    </div>
  );
}
