"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  LogIn,
  LogOut,
  CheckCircle2,
  RotateCcw,
  Home,
  Building2,
  MapPin,
  MapPinned,
  Loader2,
  Camera,
  SwitchCamera,
  X,
  AlertTriangle,
  ShieldAlert,
  QrCode,
  Coffee,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TileMap } from "@/components/shared/tile-map";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getCurrentPosition, distanceMeters } from "@/lib/geolocation";
import { isVagueFix } from "@/lib/geo";
import { isPhoneWidth } from "@/lib/viewport";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { useCameraStream, type CameraFacing } from "./use-camera-stream";
import { useClockIn, useClockOut, useEndBreak, useStartBreak, useToday } from "./hooks";
import { AttendanceStatusBadge, WORK_MODE_LABEL } from "./status-badge";
import type { AttendanceMood, AttendanceWorkMode } from "./types";

function fmtTime(iso: string | null | undefined) {
  if (!iso) return "--:--";
  return new Intl.DateTimeFormat("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Bangkok",
  }).format(new Date(iso));
}

const MOOD_OPTIONS: { value: AttendanceMood; emoji: string; label: string }[] = [
  { value: "TERRIBLE", emoji: "😣", label: "แย่มาก" },
  { value: "BAD", emoji: "🙁", label: "ไม่ค่อยดี" },
  { value: "OK", emoji: "🙂", label: "เฉยๆ" },
  { value: "GOOD", emoji: "😊", label: "ดี" },
  { value: "EXCELLENT", emoji: "😄", label: "ดีมาก" },
];

interface Coords {
  lat: number;
  lng: number;
  accuracy?: number;
}

type GpsStatus = "locating" | "ready" | "denied" | "error";

/**
 * `canWfh`: the viewer holds `attendance:offsite`. WFH counts as clocking in
 * outside the area, so the สำนักงาน / WFH switch is shown only to them (the
 * server refuses WFH without that permission anyway).
 */
export function ClockCard({ canWfh = false }: { canWfh?: boolean }) {
  const { data, isLoading, refetch } = useToday();
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  const startBreakMut = useStartBreak();
  const endBreakMut = useEndBreak();

  const [mode, setMode] = useState<AttendanceWorkMode>("ONSITE");
  const [checking, setChecking] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const [selectedMood, setSelectedMood] = useState<AttendanceMood | undefined>(undefined);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoFacing, setPhotoFacing] = useState<CameraFacing>("user");
  const [hasPhoto, setHasPhoto] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [offsite, setOffsite] = useState<{
    kind: "in" | "out";
    distance: number;
    branchName: string | null;
    mood?: AttendanceMood;
    permitted: boolean;
  } | null>(null);
  const [offsiteReason, setOffsiteReason] = useState("");
  const [qrOpen, setQrOpen] = useState(false);

  // GPS is read proactively as soon as the card mounts (Home or the Attendance
  // tab), so the status chip below already has an answer by the time the
  // employee reaches for the check-in button — no "waiting for GPS" step
  // wedged in between the tap and the actual submit.
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("locating");
  const [gpsCoords, setGpsCoords] = useState<Coords | null>(null);

  const lastCoordsRef = useRef<Coords | null>(null);
  const photoRef = useRef<string | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Front camera defaults for check-in (selfie-style identity confirmation),
  // rear camera defaults for check-out — either can be flipped with the
  // switch-camera button. QR scanning always uses the rear camera.
  const photoCam = useCameraStream(photoOpen, photoFacing);
  const qrCam = useCameraStream(qrOpen, "environment");

  // Live Bangkok clock
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  async function primeGps() {
    setGpsStatus("locating");
    try {
      const pos = await getCurrentPosition();
      const c = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      lastCoordsRef.current = c;
      setGpsCoords(c);
      setGpsStatus("ready");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setGpsStatus(msg.includes("อนุญาต") ? "denied" : "error");
    }
  }

  useEffect(() => {
    // The phone screens use their own check-in card; this desktop card is only hidden there, so it must not ask for the location too.
    if (isPhoneWidth()) return;
    primeGps();
  }, []);

  // Identity photo: only opened when the employee explicitly taps "ถ่ายรูปยืนยันตัวตน"
  // — never forced before a clock-in/out tap. Front camera by default for
  // check-in, rear camera by default for check-out (see openPhoto below);
  // either can be flipped with the switch-camera button.
  function openPhoto() {
    setPhotoFacing(hasIn ? "environment" : "user");
    setPhotoOpen(true);
  }

  function capture() {
    const video = photoCam.videoRef.current;
    if (!video) return;
    const side = Math.min(video.videoWidth, video.videoHeight) || 480;
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 480, 480);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    photoRef.current = dataUrl;
    setHasPhoto(true);
    setPhotoOpen(false);
  }

  function clearPhoto() {
    photoRef.current = null;
    setHasPhoto(false);
  }

  const record = data?.data?.record ?? null;
  const branch = data?.data?.branch ?? null;
  const hasIn = !!record?.clockInAt;
  const hasOut = !!record?.clockOutAt;
  const onBreak = !!record?.breakStartAt && !record?.breakEndAt;
  const hasGeofence = branch?.lat != null && branch?.lng != null && branch?.radiusMeters != null;
  const branchAt = hasGeofence ? { lat: branch!.lat!, lng: branch!.lng! } : null;
  const effectiveMode = hasIn ? record?.workMode ?? mode : mode;

  const gpsDistance =
    gpsCoords && hasGeofence ? distanceMeters(gpsCoords.lat, gpsCoords.lng, branch!.lat!, branch!.lng!) : null;
  const gpsInRadius = gpsDistance != null && branch?.radiusMeters != null ? gpsDistance <= branch.radiusMeters : null;

  async function toggleBreak() {
    try {
      if (onBreak) {
        await endBreakMut.mutateAsync();
        toast.success("เลิกพักแล้ว");
      } else {
        await startBreakMut.mutateAsync();
        toast.success("เริ่มพักแล้ว");
      }
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกเวลาพัก"));
    }
  }

  async function submitClockInViaQr(branchId: string) {
    setChecking(true);
    try {
      const res = await clockIn.mutateAsync({
        qrBranchId: branchId,
        workMode: "ONSITE",
        device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 380) : undefined,
      });
      toast.success(`ลงเวลาเข้างานแล้ว ${fmtTime(res?.data?.clockInAt ?? new Date().toISOString())}`);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ลงเวลาเข้างาน"));
    } finally {
      setChecking(false);
    }
  }

  async function submitClockOutViaQr(branchId: string) {
    setChecking(true);
    try {
      const res = await clockOut.mutateAsync({
        qrBranchId: branchId,
        device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 380) : undefined,
      });
      toast.success(`ลงเวลาออกงานแล้ว ${fmtTime(res?.data?.clockOutAt ?? new Date().toISOString())}`);
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ลงเวลาออกงาน"));
    } finally {
      setChecking(false);
    }
  }

  // QR scanner: once the shared camera hook has the rear-camera stream
  // ready, decode frames on an interval until a "NEXA-CHECKIN:<branchId>"
  // payload is found, then auto-submit. Payload format is unchanged even
  // though the product now presents as "GV One".
  useEffect(() => {
    if (!qrOpen || !qrCam.ready) return;
    qrIntervalRef.current = setInterval(() => {
      const video = qrCam.videoRef.current;
      if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) return;
      if (!qrCanvasRef.current) qrCanvasRef.current = document.createElement("canvas");
      const canvas = qrCanvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      const prefix = "NEXA-CHECKIN:";
      if (code?.data?.startsWith(prefix)) {
        const branchId = code.data.slice(prefix.length).trim();
        setQrOpen(false);
        if (hasIn) submitClockOutViaQr(branchId);
        else submitClockInViaQr(branchId);
      }
    }, 400);
    return () => {
      if (qrIntervalRef.current) clearInterval(qrIntervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrOpen, qrCam.ready]);

  async function resolveCoords(): Promise<Coords | null> {
    try {
      const pos = await getCurrentPosition();
      const c = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      lastCoordsRef.current = c;
      return c;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "หาตำแหน่งไม่เจอ เปิด GPS แล้วลองใหม่");
      return null;
    }
  }

  async function submitClockIn(reason?: string, cachedCoords?: Coords) {
    setChecking(true);
    try {
      const coords = cachedCoords ?? (reason ? lastCoordsRef.current : await resolveCoords());
      const res = await clockIn.mutateAsync({
        lat: coords?.lat,
        lng: coords?.lng,
        accuracy: coords?.accuracy,
        workMode: canWfh ? mode : "ONSITE",
        photo: photoRef.current ?? undefined,
        offsiteReason: reason,
        device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 380) : undefined,
      });
      toast.success(`ลงเวลาเข้างานแล้ว ${fmtTime(res?.data?.clockInAt ?? new Date().toISOString())}`);
      clearPhoto();
      setOffsite(null);
      setOffsiteReason("");
      refetch();
    } catch (err) {
      const details = err instanceof ApiError ? (err.details as { offsite?: boolean; permitted?: boolean; wfh?: boolean; distance?: number; branchName?: string | null } | undefined) : undefined;
      // A WFH refusal has no distance to show, so its message goes out as a toast.
      if (details?.offsite && !details.wfh) {
        setOffsite({ kind: "in", distance: details.distance ?? 0, branchName: details.branchName ?? null, permitted: details.permitted ?? true });
      } else {
        toast.error(err instanceof ApiError ? err.message : failText("ลงเวลาเข้างาน"));
      }
    } finally {
      setChecking(false);
    }
  }

  async function submitClockOut(mood?: AttendanceMood, reason?: string, cachedCoords?: Coords) {
    setChecking(true);
    try {
      const coords = cachedCoords ?? (reason ? lastCoordsRef.current : await resolveCoords());
      const res = await clockOut.mutateAsync({
        lat: coords?.lat,
        lng: coords?.lng,
        accuracy: coords?.accuracy,
        mood,
        photo: photoRef.current ?? undefined,
        offsiteReason: reason,
        device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 380) : undefined,
      });
      toast.success(`ลงเวลาออกงานแล้ว ${fmtTime(res?.data?.clockOutAt ?? new Date().toISOString())}`);
      clearPhoto();
      setMoodOpen(false);
      setSelectedMood(undefined);
      setOffsite(null);
      setOffsiteReason("");
      refetch();
    } catch (err) {
      const details = err instanceof ApiError ? (err.details as { offsite?: boolean; permitted?: boolean; distance?: number; branchName?: string | null } | undefined) : undefined;
      if (details?.offsite) {
        setMoodOpen(false);
        setOffsite({ kind: "out", distance: details.distance ?? 0, branchName: details.branchName ?? null, mood, permitted: details.permitted ?? true });
      } else {
        toast.error(err instanceof ApiError ? err.message : failText("ลงเวลาออกงาน"));
      }
    } finally {
      setChecking(false);
    }
  }

  /**
   * One tap does the whole thing — GPS was already primed when the card
   * mounted, so this reuses that fix instead of asking the browser again.
   * ONSITE/OUTSIDE submits straight away; if the server finds the fix
   * outside the branch's geofence, the existing offsite-reason dialog
   * catches it (see submitClockIn's catch above). WFH skips location
   * entirely, matching the previous behavior.
   */
  function startClockIn() {
    if (mode === "WFH") {
      submitClockIn();
      return;
    }
    submitClockIn(undefined, gpsCoords ?? undefined);
  }

  function startClockOut(mood?: AttendanceMood) {
    if (record?.workMode === "WFH") {
      submitClockOut(mood);
      return;
    }
    submitClockOut(mood, undefined, gpsCoords ?? undefined);
  }

  function confirmOffsite() {
    if (!offsiteReason.trim()) {
      toast.error("ใส่เหตุผลที่ทำงานนอกสถานที่");
      return;
    }
    if (offsite?.kind === "in") submitClockIn(offsiteReason.trim());
    else submitClockOut(offsite?.mood, offsiteReason.trim());
  }

  const todayLabel = now
    ? new Intl.DateTimeFormat("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }).format(now)
    : "";
  const clockLabel = now
    ? new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Bangkok" }).format(now)
    : "--:--:--";

  return (
    <section className="relative overflow-hidden rounded-lg bg-bar p-6 text-white sm:p-8">

      <button
        type="button"
        onClick={() => refetch()}
        aria-label="รีเฟรช"
        className="absolute top-5 right-5 flex size-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 hover:text-white md:size-10"
      >
        <RotateCcw className="size-4" aria-hidden="true" />
      </button>

      <div className="relative space-y-1.5">
        <p className="text-sm text-slate-300">{todayLabel}</p>
        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className="font-mono text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">{clockLabel}</span>
          {record && <AttendanceStatusBadge status={record.status} onDark />}
          {record?.workMode === "WFH" && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-white/10 px-2 py-0.5 text-xs font-medium text-white">
              <Home className="size-3" /> {WORK_MODE_LABEL.WFH}
            </span>
          )}
          {record?.workMode === "OUTSIDE" && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-white/10 px-2 py-0.5 text-xs font-medium text-white">
              <MapPin className="size-3" /> {WORK_MODE_LABEL.OUTSIDE}
            </span>
          )}
          {record?.earlyLeaveOut && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-warning px-2 py-0.5 text-xs font-medium text-warning-foreground">
              ออกก่อนเวลา
            </span>
          )}
        </div>
      </div>

      {/* Mode toggle — persistent, no dialog needed to reach it */}
      {canWfh && !isLoading && !hasIn && !hasOut && (
        <div className="relative mt-5 flex rounded-lg bg-white/5 p-1">
          <button
            type="button"
            onClick={() => setMode("ONSITE")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition",
              mode === "ONSITE" ? "bg-white text-slate-900" : "text-slate-300",
            )}
          >
            <Building2 className="size-3.5" /> สำนักงาน
          </button>
          <button
            type="button"
            onClick={() => setMode("WFH")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition",
              mode === "WFH" ? "bg-white text-slate-900" : "text-slate-300",
            )}
          >
            <Home className="size-3.5" /> WFH
          </button>
        </div>
      )}

      {/* GPS status — resolved proactively, always visible before the tap so
          there's never a surprise once the employee actually checks in/out. */}
      {!isLoading && !hasOut && effectiveMode !== "WFH" && (
        <GpsStatusChip
          status={gpsStatus}
          hasGeofence={hasGeofence}
          distance={gpsDistance}
          accuracy={gpsCoords?.accuracy}
          radius={branch?.radiusMeters}
          inRadius={gpsInRadius}
          onRetry={primeGps}
          showMap={showMap}
          onToggleMap={() => setShowMap((v) => !v)}
        />
      )}
      {!isLoading && !hasOut && effectiveMode === "WFH" && (
        <p className="relative mt-3 flex items-center gap-1.5 text-xs text-slate-300">
          <Home className="size-3.5" /> ทำงานจากที่บ้าน ไม่ต้องตรวจตำแหน่ง
        </p>
      )}

      {showMap && branchAt && gpsCoords && (
        <div className="relative mt-3">
          <TileMap
            center={branchAt}
            fitPoints={[branchAt, gpsCoords]}
            fence={{ at: branchAt, radius: branch!.radiusMeters!, outside: gpsInRadius === false }}
            pin={branchAt}
            me={gpsCoords}
            interactive
            className="h-56 w-full rounded-lg"
          />
        </div>
      )}

      {/* Primary action — one big, unmistakable button; taps straight through to the API */}
      <div className="relative mt-5">
        {isLoading ? (
          <Skeleton className="h-14 w-full bg-white/10" />
        ) : hasOut ? (
          <div className="flex h-14 items-center justify-center gap-2 rounded-lg bg-success text-success-foreground">
            <CheckCircle2 className="size-5" /> ลงเวลาครบแล้ววันนี้
          </div>
        ) : (
          <div className="flex gap-2">
            {hasIn ? (
              <Button
                size="lg"
                className="h-14 flex-1 gap-2 rounded-lg bg-white text-base font-semibold text-slate-900 hover:bg-slate-100"
                disabled={checking}
                onClick={() => {
                  setSelectedMood(undefined);
                  setMoodOpen((v) => !v);
                }}
              >
                {checking ? <Loader2 className="size-5 animate-spin" /> : <LogOut className="size-5" />} ลงเวลาออกงาน
              </Button>
            ) : (
              <Button
                size="lg"
                className="h-14 flex-1 gap-2 rounded-lg bg-white text-base font-semibold text-bar hover:bg-white/90 active:bg-white/80"
                disabled={checking}
                onClick={startClockIn}
              >
                {checking ? <Loader2 className="size-5 animate-spin" /> : <LogIn className="size-5" />} ลงเวลาเข้างาน
              </Button>
            )}
            {!moodOpen && (
              <Button
                type="button"
                variant="outline"
                disabled={checking}
                onClick={() => setQrOpen(true)}
                className="h-14 flex-1 gap-2 rounded-lg border-white/15 bg-white/5 text-sm font-semibold text-white hover:bg-white/10"
                aria-label="สแกน QR ที่สำนักงาน"
              >
                <QrCode className="size-5" /> สแกน QR
              </Button>
            )}
          </div>
        )}

        {/* Mood picker — select a mood (or none), then confirm with the big
            "บันทึกเวลาออกงาน" button below; picking an emoji only highlights
            it, it no longer submits the checkout by itself. */}
        {moodOpen && (
          <div className="mt-3 space-y-3 rounded-lg bg-white/5 p-3">
            <p className="text-center text-xs text-slate-300">วันนี้เป็นอย่างไรบ้าง?</p>
            <div className="flex items-center justify-between">
              {MOOD_OPTIONS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  disabled={checking}
                  aria-pressed={selectedMood === m.value}
                  onClick={() => setSelectedMood((v) => (v === m.value ? undefined : m.value))}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg px-2 py-1.5 transition active:scale-95 disabled:opacity-40",
                    selectedMood === m.value ? "bg-sidebar-primary/20 ring-1 ring-sidebar-primary/50" : "hover:bg-white/10",
                  )}
                >
                  <span className="text-2xl">{m.emoji}</span>
                  <span className="text-xs text-slate-300">{m.label}</span>
                </button>
              ))}
            </div>
            <Button
              type="button"
              className="h-12 w-full gap-2 rounded-lg bg-white text-sm font-semibold text-slate-900 hover:bg-slate-100"
              disabled={checking}
              onClick={() => startClockOut(selectedMood)}
            >
              {checking ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />} บันทึกเวลาออกงาน
            </Button>
          </div>
        )}

        {/* Optional identity photo — never blocks the primary tap; attach it
            ahead of time if wanted, or leave it and check in/out with nothing. */}
        {!hasOut && !moodOpen && (
          <button
            type="button"
            onClick={() => (hasPhoto ? clearPhoto() : openPhoto())}
            className="mx-auto mt-3 flex items-center gap-1.5 text-xs text-slate-300 underline-offset-2 hover:text-white hover:underline"
          >
            {hasPhoto ? (
              <>
                <CheckCircle2 className="size-3.5 text-white" /> แนบรูปแล้ว แตะเพื่อลบ
              </>
            ) : (
              <>
                <Camera className="size-3.5" /> ถ่ายรูปยืนยันตัวตน (ไม่บังคับ)
              </>
            )}
          </button>
        )}
      </div>

      {/* Break toggle: only while clocked in, not yet clocked out, and not after the day's one break has ended (the server allows one break a day) */}
      {hasIn && !hasOut && !(record?.breakStartAt && record?.breakEndAt) && (
        <div className="relative mt-3">
          <Button
            type="button"
            variant="outline"
            className={cn(
              "h-10 w-full gap-2 rounded-lg border-white/15 bg-white/5 text-sm font-medium text-white hover:bg-white/10",
              onBreak && "border-warning bg-warning text-warning-foreground hover:bg-warning/90",
            )}
            disabled={startBreakMut.isPending || endBreakMut.isPending}
            onClick={toggleBreak}
          >
            {startBreakMut.isPending || endBreakMut.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Coffee className="size-4" />
            )}
            {onBreak ? "เลิกพัก" : "เริ่มพัก"}
          </Button>
        </div>
      )}

      {/* In / out summary */}
      <div className="relative mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-5">
        <div>
          <p className="text-xs text-slate-300">เวลาเข้า</p>
          <p className="mt-0.5 font-mono text-lg font-medium tabular-nums">{fmtTime(record?.clockInAt)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-300">เวลาออก</p>
          <p className="mt-0.5 font-mono text-lg font-medium tabular-nums">{fmtTime(record?.clockOutAt)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-300">เวลาพัก</p>
          <p className="mt-0.5 font-mono text-lg font-medium tabular-nums">
            {onBreak
              ? "กำลังพัก"
              : record?.breakStartAt && record?.breakEndAt
                ? `${Math.round(
                    (new Date(record.breakEndAt).getTime() - new Date(record.breakStartAt).getTime()) / 60000,
                  )} นาที`
                : "--:--"}
          </p>
        </div>
      </div>

      {/* Optional identity photo capture — opened only on request. Front
          camera by default on check-in, rear on check-out; switchable
          either way. Front-camera preview is mirrored (selfie convention)
          but the captured JPEG itself is never flipped. */}
      <Dialog open={photoOpen} onOpenChange={setPhotoOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>ถ่ายรูปยืนยันตัวตน</DialogTitle>
            <DialogDescription>ใช้ยืนยันตัวตนเพิ่มเติม ไม่บังคับ ปิดหน้าต่างนี้ได้ทุกเมื่อ</DialogDescription>
          </DialogHeader>
          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-slate-900">
            <video
              ref={photoCam.videoRef}
              playsInline
              muted
              className={cn("size-full object-cover", photoFacing === "user" && "-scale-x-100")}
            />
            {!photoCam.ready && !photoCam.error && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">
                <Loader2 className="mr-2 size-4 animate-spin" /> กำลังเปิดกล้อง…
              </div>
            )}
            {photoCam.error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-300">
                <AlertTriangle className="size-5 text-white" />
                {photoCam.errorMessage ?? "เปิดกล้องไม่ได้"}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPhotoFacing((f) => (f === "user" ? "environment" : "user"))}
              className="absolute top-2 left-2 flex size-10 items-center justify-center rounded-full bg-black/60 text-white"
              aria-label="สลับกล้องหน้า/หลัง"
            >
              <SwitchCamera className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setPhotoOpen(false)}
              className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-black/60 text-white"
              aria-label="ปิด"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              onClick={() => setPhotoFacing((f) => (f === "user" ? "environment" : "user"))}
            >
              <SwitchCamera className="size-4" /> สลับกล้อง
            </Button>
            <Button type="button" className="flex-1" onClick={capture} disabled={!photoCam.ready}>
              <Camera className="size-4" /> ถ่ายรูป
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* QR check-in/out — scans the branch's posted QR code instead of GPS */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>สแกน QR เพื่อ{hasIn ? "ลงเวลาออกงาน" : "ลงเวลาเข้างาน"}</DialogTitle>
            <DialogDescription>เล็งกล้องไปที่ QR ที่ติดไว้หน้างาน</DialogDescription>
          </DialogHeader>
          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-slate-900">
            <video ref={qrCam.videoRef} playsInline muted className="size-full object-cover" />
            {!qrCam.ready && !qrCam.error && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">
                <Loader2 className="mr-2 size-4 animate-spin" /> กำลังเปิดกล้อง…
              </div>
            )}
            {qrCam.error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-300">
                <AlertTriangle className="size-5 text-white" />
                {qrCam.errorMessage ?? "เปิดกล้องไม่ได้"}
              </div>
            )}
            <button
              type="button"
              onClick={() => setQrOpen(false)}
              className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-black/60 text-white"
              aria-label="ปิด"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Off-site fallback — only appears when the server actually rejects the location.
          Without `attendance:offsite`, there's no reason field at all — HR must grant
          the permission first (per-employee, via the role/permission matrix). */}
      <Dialog open={!!offsite} onOpenChange={(v) => !v && setOffsite(null)} disablePointerDismissal>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-warning">
              <AlertTriangle className="size-5" /> อยู่นอกพื้นที่ทำงาน
            </DialogTitle>
            <DialogDescription>
              {offsite?.branchName ? `${offsite.branchName} ` : ""}ห่าง {offsite?.distance.toLocaleString()} เมตร
              {offsite?.permitted === false
                ? " คุณไม่มีสิทธิ์ลงเวลานอกพื้นที่บริษัท"
                : " ระบุเหตุผลเพื่อลงเวลานอกสถานที่"}
            </DialogDescription>
          </DialogHeader>
          {offsite?.permitted === false ? (
            <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
              <ShieldAlert className="size-4 shrink-0 text-warning" />
              ถ้าต้องทำงานนอกสถานที่เป็นประจำ ติดต่อ HR เพื่อขอสิทธิ์
            </div>
          ) : (
            <>
              <Textarea
                rows={2}
                autoFocus
                value={offsiteReason}
                onChange={(e) => setOffsiteReason(e.target.value)}
                placeholder="เช่น ออกพบลูกค้า / ส่งของนอกสถานที่ / ทำงานไซต์งาน"
              />
              <Button type="button" className="w-full" onClick={confirmOffsite} disabled={checking}>
                {checking ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} ยืนยัน{offsite?.kind === "out" ? "ลงเวลาออกงาน" : "ลงเวลาเข้างาน"}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function GpsStatusChip({
  status,
  hasGeofence,
  distance,
  accuracy,
  radius,
  inRadius,
  onRetry,
  showMap,
  onToggleMap,
}: {
  status: GpsStatus;
  hasGeofence: boolean;
  distance: number | null;
  accuracy?: number;
  radius?: number | null;
  inRadius: boolean | null;
  onRetry: () => void;
  showMap: boolean;
  onToggleMap: () => void;
}) {
  if (status === "locating") {
    return (
      <div className="relative mt-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">
        <Loader2 className="size-3.5 shrink-0 animate-spin" /> GPS กำลังค้นหา…
      </div>
    );
  }

  if (status === "denied") {
    return (
      <div className="relative mt-3 flex items-center justify-between gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-white">
        <span className="flex items-center gap-2">
          <ShieldAlert className="size-3.5 shrink-0 text-white" /> ยังไม่อนุญาตตำแหน่ง เปิดสิทธิ์ตำแหน่งในตั้งค่าเบราว์เซอร์
        </span>
        <button type="button" onClick={onRetry} className="shrink-0 font-medium underline-offset-2 hover:underline">
          ลองใหม่
        </button>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="relative mt-3 flex items-center justify-between gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-white">
        <span className="flex items-center gap-2">
          <AlertTriangle className="size-3.5 shrink-0 text-white" /> หาตำแหน่งไม่เจอ เปิด GPS แล้วกด ลองใหม่
        </span>
        <button type="button" onClick={onRetry} className="shrink-0 font-medium underline-offset-2 hover:underline">
          ลองใหม่
        </button>
      </div>
    );
  }

  if (!hasGeofence) {
    return (
      <div className="relative mt-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">
        <MapPinned className="size-3.5 shrink-0 text-white" /> GPS พร้อม ไม่ตรวจระยะ ลงเวลาได้ทุกที่
      </div>
    );
  }

  // Inside the fence but the fix is loose: say so, as the phone does. Display only; the server decides the geofence.
  const unclear = inRadius === true && isVagueFix(accuracy, radius);
  const warn = !inRadius || unclear;
  const where = unclear ? "ตำแหน่งยังไม่ชัด" : `GPS พร้อม · ${inRadius ? "ในพื้นที่" : "นอกพื้นที่"}`;

  return (
    <div className="relative mt-3 space-y-1.5">
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs",
          warn ? "bg-warning text-warning-foreground" : "bg-white/10 text-white",
        )}
      >
        <span className="flex items-center gap-2">
          {warn ? (
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <MapPinned className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          {where} · ห่าง {Math.round(distance ?? 0).toLocaleString()} เมตร
          {accuracy != null && ` (±${Math.round(accuracy)} เมตร)`}
        </span>
        <button type="button" onClick={onToggleMap} className="shrink-0 font-medium underline-offset-2 hover:underline">
          {showMap ? "ซ่อนแผนที่" : "ดูแผนที่"}
        </button>
      </div>
    </div>
  );
}
