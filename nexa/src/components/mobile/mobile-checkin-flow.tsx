"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, CheckCircle2, Loader2, MapPin, Maximize2, RotateCcw, SwitchCamera, X, Zap, ZapOff } from "lucide-react";
import { TileMap, type LatLng } from "@/components/shared/tile-map";
import { StatusChip } from "@/components/shared/status-chip";
import { focusOutline } from "@/components/ui/selectable-card";
import { cn } from "@/lib/utils";
import { getCurrentPosition, distanceMeters } from "@/lib/geolocation";
import { isVagueFix } from "@/lib/geo";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { useCameraStream, type CameraFacing } from "@/features/attendance/use-camera-stream";
import { useClockIn, useClockOut, useToday } from "@/features/attendance/hooks";
import { useBackButton } from "@/hooks/use-back-button";
import { useAuth } from "@/features/auth/auth-context";
import type { AttendanceMood } from "@/features/attendance/types";

type Step = "mood" | "map" | "camera" | "preview" | "processing" | "offsite" | "success" | "error";

interface Coords {
  lat: number;
  lng: number;
  accuracy?: number;
}

/** Longest side of the saved photo; sharp enough to read, small enough to keep each photo near 150 KB. */
const PHOTO_MAX_SIDE = 1280;

/** Mood is asked once, when clocking out (the only time the system stores it). Four faces keep the tiles big enough to tap. */
const MOOD_CHOICES: { value: AttendanceMood; emoji: string; label: string }[] = [
  { value: "TERRIBLE", emoji: "😣", label: "แย่มาก" },
  { value: "BAD", emoji: "🙁", label: "ไม่ค่อยดี" },
  { value: "OK", emoji: "🙂", label: "เฉยๆ" },
  { value: "GOOD", emoji: "😊", label: "ดี" },
];

/** After the shutter the photo shows for this long and is then used on its own; touching the photo holds it, "ถ่ายใหม่" retakes. Saves a tap on every good photo. */
const AUTO_CONFIRM_SECONDS = 4;

/** Height of what the person sees right now (follows the browser bars and the keyboard); undefined where the browser has no visualViewport. */
function useVisibleHeight(): number | undefined {
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setHeight(Math.round(vv.height));
    update();
    vv.addEventListener("resize", update);
    return () => vv.removeEventListener("resize", update);
  }, []);
  return height;
}

/**
 * Full-screen check-in/out wizard for phones — the ONLY way employees check
 * in/out on mobile. Reuses the exact same data layer as the desktop
 * ClockCard (useClockIn/useClockOut, useCameraStream, getCurrentPosition,
 * ApiError.details.offsite handling) so the underlying business logic and
 * API are unchanged; only the presentation is mobile-specific — one linear
 * map (mood and the off-site note live on it) → camera → photo (used on its own after 3 s) → GPS/save → success, no break/QR controls.
 */
export function MobileCheckinFlow({
  mode,
  skipCapture,
  wfhNote,
  onClose,
  onDone,
}: {
  mode: "in" | "out";
  skipCapture?: boolean;
  /** WFH clock-in only: the employee's optional note, typed on the card before the flow opens. */
  wfhNote?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { can } = useAuth();
  const visibleHeight = useVisibleHeight();
  const { data: todayData } = useToday();
  const clockIn = useClockIn();
  const clockOut = useClockOut();

  // Phone check-in is one screen (map + mood + one button). Only working-from-home clock-out has no map, so it keeps the mood screen.
  const [step, setStep] = useState<Step>(skipCapture ? (mode === "out" ? "mood" : "processing") : "map");
  const [mood, setMood] = useState<AttendanceMood | undefined>(undefined);
  const [saveStage, setSaveStage] = useState<"gps" | "save">("gps");
  const [photo, setPhoto] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  // `optional`: an off-site clock-out, which is never refused; the reason is only for HR to read.
  const [offsiteInfo, setOffsiteInfo] = useState<{ distance: number; branchName: string | null; permitted: boolean; optional?: boolean } | null>(null);
  const [offsiteReason, setOffsiteReason] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [resultRecord, setResultRecord] = useState<{
    clockInAt: string | null;
    clockOutAt: string | null;
    clockInDistance: number | null;
    clockOutDistance: number | null;
    status: string;
  } | null>(null);

  const [facing, setFacing] = useState<CameraFacing>("environment");
  const cam = useCameraStream(step === "camera" && !skipCapture, facing, { sharp: true });
  const submittingRef = useRef(false);

  // The phone's back button steps back through the flow (confirm -> camera -> map) and only from the first screen
  // closes it; it used to leave the app and throw the photo and location away. While saving it does nothing.
  useBackButton(true, () => {
    if (step === "preview") {
      setStep("camera");
      return "stay";
    }
    if (step === "camera") {
      setStep("map");
      return "stay";
    }
    if (step === "processing") return "stay";
    if (step === "success") onDone();
    else onClose();
    return "leave";
  });

  const branch = todayData?.data?.branch ?? null;
  const hasGeofence = branch?.lat != null && branch?.lng != null && branch?.radiusMeters != null;

  // Prime GPS as soon as the wizard opens (parallel with the camera), so
  // it's usually ready by the time the employee confirms their photo.
  useEffect(() => {
    if (skipCapture) return;
    let cancelled = false;
    getCurrentPosition()
      .then((pos) => {
        if (cancelled) return;
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      })
      .catch((e) => {
        if (!cancelled) setGpsError(e instanceof Error ? e.message : "ระบุตำแหน่งไม่สำเร็จ");
      });
    return () => {
      cancelled = true;
    };
  }, [skipCapture]);

  // Working from home has no photo or location step: record the time as soon as the wizard opens.
  useEffect(() => {
    if (skipCapture && mode === "in") void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipCapture]);

  useEffect(() => {
    const track = cam.streamRef.current?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
    setTorchSupported(!!caps?.torch);
  }, [cam.ready, cam.streamRef]);

  async function toggleTorch() {
    const track = cam.streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // Best-effort only — some browsers advertise the capability but reject it.
    }
  }

  function capture() {
    const video = cam.videoRef.current;
    if (!video || !video.videoWidth) return;
    // Save exactly what the full-screen viewfinder shows: the video fills the
    // screen with object-cover, so crop the frame to the screen's aspect ratio.
    const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
    const cropW = video.clientWidth / scale;
    const cropH = video.clientHeight / scale;
    const cropX = (video.videoWidth - cropW) / 2;
    const cropY = (video.videoHeight - cropH) / 2;
    const shrink = Math.min(1, PHOTO_MAX_SIDE / Math.max(cropW, cropH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(cropW * shrink);
    canvas.height = Math.round(cropH * shrink);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas.toDataURL("image/jpeg", 0.8));
    setStep("preview");
  }

  /** Leaving the mood screen (a pick, or "ข้าม" with none): working from home saves straight away, otherwise on to the map. */
  function afterMood(picked?: AttendanceMood) {
    setMood(picked);
    void submit(undefined, picked);
  }

  async function submit(reason?: string, pickedMood?: AttendanceMood) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setStep("processing");
    setSaveStage("gps");
    setSubmitError(null);

    let point = coords;
    if (!point && !skipCapture && !reason) {
      try {
        const pos = await getCurrentPosition();
        point = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        setCoords(point);
      } catch (e) {
        setGpsError(e instanceof Error ? e.message : "ระบุตำแหน่งไม่สำเร็จ");
      }
    }

    setSaveStage("save");
    const payload = {
      lat: point?.lat,
      lng: point?.lng,
      accuracy: point?.accuracy,
      photo: photo ?? undefined,
      offsiteReason: reason ?? (skipCapture && mode === "in" ? wfhNote : undefined),
      mood: mode === "out" ? (pickedMood ?? mood) : undefined,
      workMode: skipCapture ? ("WFH" as const) : undefined,
      device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 380) : undefined,
    };

    try {
      const res = mode === "in" ? await clockIn.mutateAsync(payload) : await clockOut.mutateAsync(payload);
      setResultRecord(res.data);
      setOffsiteInfo(null);
      setStep("success");
    } catch (err) {
      const details =
        err instanceof ApiError
          ? (err.details as { offsite?: boolean; permitted?: boolean; distance?: number; branchName?: string | null } | undefined)
          : undefined;
      if (details?.offsite) {
        setOffsiteInfo({ distance: details.distance ?? 0, branchName: details.branchName ?? null, permitted: details.permitted ?? true });
        setStep("offsite");
      } else {
        // A dropped connection reaches here as a raw TypeError ("Failed to
        // fetch") — an English browser string that tells a warehouse worker
        // nothing. Say what happened and that the photo is still there.
        const offline =
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          (err instanceof ApiError && err.code === "NETWORK") ||
          (err instanceof TypeError && !(err instanceof ApiError));
        setSubmitError(
          offline
            ? "ไม่มีสัญญาณอินเทอร์เน็ต ยังไม่ได้บันทึกเวลา รูปที่ถ่ายยังอยู่ กด ลองใหม่ เมื่อสัญญาณกลับมา"
            : err instanceof ApiError
              ? err.message
              : failText("ลงเวลา"),
        );
        setStep("error");
      }
    } finally {
      submittingRef.current = false;
    }
  }

  function confirmOffsite() {
    const reason = offsiteReason.trim();
    if (offsiteInfo?.optional) {
      submit(reason || undefined);
      return;
    }
    if (!reason) return;
    submit(reason);
  }

  // Clocking out outside the area is allowed (people leave for a customer or a job outside). The optional note for HR is typed
  // on the map screen, so saving goes straight through; the server records the distance either way.
  function confirmCapture() {
    // Only an off-site note is sent: the box is shown only outside the area, so one typed before the fix moved inside is dropped.
    const outside = distance != null && geo.radius != null && distance > geo.radius;
    const note = mode === "out" && outside ? offsiteReason.trim() : "";
    void submit(note || undefined);
  }

  const title = mode === "in" ? "ลงเวลาเข้างาน" : "ลงเวลาออกงาน";
  const onCamera = step === "camera" || step === "preview";
  const distance = coords && hasGeofence ? distanceMeters(coords.lat, coords.lng, branch!.lat!, branch!.lng!) : null;
  const geo: Geo = {
    branchName: branch?.name ?? null,
    branchAt: hasGeofence ? { lat: branch!.lat!, lng: branch!.lng! } : null,
    radius: branch?.radiusMeters ?? null,
    me: coords,
    distance,
    gpsError,
  };

  return (
    <div
      data-gv-fullscreen
      // Tells globals.css to paint the area past the layer's edges black on the camera steps, the layer's page colour otherwise.
      data-gv-dark={onCamera || undefined}
      // On some Android phones `bottom: 0` stops about 22px short of the screen's bottom and the page behind shows through (the "เมนูด่วน"
      // strip in the owner's screenshots, 16 Dec 2026). The visual viewport is what the person actually sees, so its height wins when known.
      // globals.css also paints past the layer's edges in its own colour, so if a gap is left the home page cannot show in it.
      style={visibleHeight ? { height: visibleHeight } : undefined}
      className={cn(
        // Above the phone tab bar (z-40) and the iOS status strip (z-60). data-gv-fullscreen also hides the tab bar via CSS.
        "fixed inset-x-0 top-0 bottom-0 z-[70] flex flex-col overflow-hidden pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:hidden",
        onCamera ? "bg-black text-white" : "gv-lg-bg gv-login-scope text-foreground",
      )}
    >
      {(onCamera || step === "processing" || step === "error") && (
        <FlowHeader title={title} dark={onCamera} onClose={onClose} />
      )}

      {step === "mood" && <MoodStep onPick={afterMood} onClose={onClose} />}

      {/* First screen: the whole map, the mood (clock-out only) and one button. The camera only opens (and asks for permission) when the person presses it. */}
      {step === "map" && (
        <FullMapView
          geo={geo}
          title={title}
          onClose={onClose}
          onNext={() => setStep("camera")}
          mode={mode}
          canOffsite={can("attendance:offsite")}
          mood={mood}
          onMoodChange={setMood}
          note={offsiteReason}
          onNoteChange={setOffsiteReason}
        />
      )}

      {step === "camera" && (
        <CameraStep
          videoRef={cam.videoRef}
          ready={cam.ready}
          error={cam.error}
          errorMessage={cam.errorMessage}
          facing={facing}
          onSwitchCamera={() => setFacing((f) => (f === "user" ? "environment" : "user"))}
          torchOn={torchOn}
          torchSupported={torchSupported}
          onToggleTorch={toggleTorch}
          onCapture={capture}
          onSkip={confirmCapture}
          geo={geo}
          onOpenMap={() => setStep("map")}
        />
      )}

      {step === "preview" && photo && <PreviewStep photo={photo} onRetake={() => setStep("camera")} onConfirm={confirmCapture} />}

      {step === "processing" && <ProcessingStep stage={saveStage} hasPhoto={!!photo} />}

      {step === "offsite" && offsiteInfo && (
        <OffsiteStep
          info={offsiteInfo}
          geo={geo}
          reason={offsiteReason}
          onReasonChange={setOffsiteReason}
          onCancel={onClose}
          onConfirm={confirmOffsite}
          pending={clockIn.isPending || clockOut.isPending}
          actionLabel={title}
        />
      )}

      {step === "error" && (
        <ErrorStep message={submitError} onRetry={() => (skipCapture || photo ? confirmCapture() : setStep("camera"))} onCancel={onClose} />
      )}

      {step === "success" && (
        <SuccessStep
          mode={mode}
          record={resultRecord}
          isLate={mode === "in" && resultRecord?.status === "LATE"}
          photo={photo}
          geo={geo}
          onDone={onDone}
        />
      )}
    </div>
  );
}

/** What the screens need to draw the map and the distance: the branch circle, where the phone is, and how far apart they are. */
interface Geo {
  branchName: string | null;
  branchAt: LatLng | null;
  radius: number | null;
  me: Coords | null;
  distance: number | null;
  gpsError: string | null;
}

const CAM_GLASS = "gv-lg-cam";

function FlowHeader({ title, dark, onClose }: { title: string; dark: boolean; onClose: () => void }) {
  return (
    <div
      className={cn(
        "z-10 flex items-center gap-2.5 px-3.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-2",
        dark ? "absolute inset-x-0 top-0" : "shrink-0 text-foreground",
      )}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="ยกเลิก"
        className={cn("flex size-11 shrink-0 items-center justify-center rounded-full transition active:scale-95", dark ? CAM_GLASS : "gv-lg")}
      >
        <X className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg leading-snug font-bold">{title}</p>
      </div>
    </div>
  );
}

/** Both the branch circle and the person in view when they are known; otherwise whichever one exists. */
function mapProps(geo: Geo) {
  const center = geo.me && geo.branchAt ? { lat: (geo.me.lat + geo.branchAt.lat) / 2, lng: (geo.me.lng + geo.branchAt.lng) / 2 } : (geo.branchAt ?? geo.me);
  return {
    center,
    fitPoints: geo.me && geo.branchAt ? [geo.me, geo.branchAt] : undefined,
    fence: geo.branchAt && geo.radius != null ? { at: geo.branchAt, radius: geo.radius, outside: geo.distance != null && geo.distance > geo.radius } : undefined,
    pin: geo.branchAt ?? undefined,
    me: geo.me ?? undefined,
  };
}

/** Whole metres in Thai digits grouping, e.g. 1,250. */
const fmtM = (n: number) => Math.round(n).toLocaleString("th-TH");

/** One line for the camera chip: how far, inside or outside, how sure the fix is. */
function cameraChipText(geo: Geo, vague: boolean): string {
  if (!geo.me) return geo.gpsError ? "หาตำแหน่งไม่ได้" : "กำลังหาตำแหน่ง…";
  if (geo.distance == null || geo.radius == null) return "GPS พร้อม";
  const accText = geo.me.accuracy != null ? ` (±${fmtM(geo.me.accuracy)} ม.)` : "";
  return `ห่าง ${fmtM(geo.distance)} ม. ${geo.distance <= geo.radius ? "ในพื้นที่" : "นอกพื้นที่"}${accText}${vague ? " สัญญาณไม่ชัด" : ""}`;
}

function CameraStep({
  videoRef,
  ready,
  error,
  errorMessage,
  facing,
  onSwitchCamera,
  torchOn,
  torchSupported,
  onToggleTorch,
  onCapture,
  onSkip,
  geo,
  onOpenMap,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  ready: boolean;
  error: boolean;
  errorMessage: string | null;
  facing: CameraFacing;
  onSwitchCamera: () => void;
  torchOn: boolean;
  torchSupported: boolean;
  onToggleTorch: () => void;
  onCapture: () => void;
  onSkip: () => void;
  geo: Geo;
  onOpenMap: () => void;
}) {
  const inside = geo.distance != null && geo.radius != null ? geo.distance <= geo.radius : null;
  const vague = isVagueFix(geo.me?.accuracy, geo.radius);
  return (
    <div className="absolute inset-0 overflow-hidden">
      <video ref={videoRef} playsInline muted className={cn("absolute inset-0 size-full object-cover", facing === "user" && "-scale-x-100")} />
      {!ready && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-300">
          <Loader2 className="size-6 animate-spin motion-reduce:animate-[spin_2.5s_linear_infinite]" /> กำลังเปิดกล้อง…
        </div>
      )}
      {error && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertTriangle className="size-8 text-white" aria-hidden="true" />
          <p className="text-sm text-slate-200">{errorMessage ?? "เปิดกล้องไม่ได้"}</p>
          <button type="button" onClick={onSkip} className="mt-2 min-h-11 px-3 text-sm text-slate-300 underline underline-offset-2">
            ข้ามขั้นตอนถ่ายรูปแล้วลงเวลาต่อ
          </button>
        </div>
      )}

      {/* Corner marks to help line the face up; they only guide the eye, nothing checks the face. */}
      <div aria-hidden="true" className="pointer-events-none absolute top-[54%] left-1/2 h-[230px] w-[250px] -translate-x-1/2 -translate-y-1/2">
        <span className="absolute top-0 left-0 size-9 rounded-tl-[18px] border-t-[3px] border-l-[3px] border-[#90caf9]" />
        <span className="absolute top-0 right-0 size-9 rounded-tr-[18px] border-t-[3px] border-r-[3px] border-[#90caf9]" />
        <span className="absolute bottom-0 left-0 size-9 rounded-bl-[18px] border-b-[3px] border-l-[3px] border-[#90caf9]" />
        <span className="absolute right-0 bottom-0 size-9 rounded-br-[18px] border-r-[3px] border-b-[3px] border-[#90caf9]" />
      </div>

      <button
        type="button"
        onClick={onOpenMap}
        aria-label="กลับไปดูแผนที่"
        className={cn(CAM_GLASS, "absolute top-[calc(env(safe-area-inset-top)+4.75rem)] left-1/2 z-10 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-sm px-4 text-sm font-semibold active:scale-95")}
      >
        {inside != null ? (
          inside && !vague ? (
            <CheckCircle2 className="size-4" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-4" aria-hidden="true" />
          )
        ) : (
          <MapPin className="size-4" aria-hidden="true" />
        )}
        <span role="status" aria-live="polite">
          {cameraChipText(geo, vague)}
        </span>
        <Maximize2 className="size-4 opacity-80" aria-hidden="true" />
      </button>

      <div className={cn(CAM_GLASS, "absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.875rem)] z-10 rounded-lg px-4 pt-3.5 pb-4")}>
        <p className="mb-2.5 text-center text-sm text-white/90">ถือให้นิ่ง แล้วกดถ่ายรูป</p>
        <div className="flex items-center justify-center gap-8">
          {torchSupported ? (
            <button
              type="button"
              onClick={onToggleTorch}
              className={cn(CAM_GLASS, "flex size-11 items-center justify-center rounded-full")}
              aria-label="แฟลช"
              aria-pressed={torchOn}
            >
              {torchOn ? <Zap className="size-5 text-[#90caf9]" /> : <ZapOff className="size-5" />}
            </button>
          ) : (
            <span className="size-11" />
          )}
          <button
            type="button"
            onClick={onCapture}
            disabled={!ready}
            className="flex size-[78px] items-center justify-center rounded-full border-4 border-white bg-transparent transition active:scale-95 motion-reduce:active:scale-100 disabled:opacity-40"
            aria-label="ถ่ายรูป"
          >
            <span className="flex size-[60px] items-center justify-center rounded-full bg-white text-primary">
              <Camera className="size-7" />
            </span>
          </button>
          <button type="button" onClick={onSwitchCamera} className={cn(CAM_GLASS, "flex size-11 items-center justify-center rounded-full")} aria-label="สลับกล้องหน้า/หลัง">
            <SwitchCamera className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** The headline over the map: where the person stands, or why that is not known yet. */
function mapTitle(geo: Geo, inside: boolean | null, vague: boolean): string {
  if (!geo.me) return geo.gpsError ? "หาตำแหน่งไม่ได้" : "กำลังหาตำแหน่ง…";
  if (inside === false) return "อยู่นอกพื้นที่ทำงาน";
  if (inside) return vague ? "ตำแหน่งยังไม่ชัด" : "อยู่ในพื้นที่ทำงาน";
  return "ได้ตำแหน่งแล้ว";
}

/** First screen of check-in: the whole map (drag to move, plus and minus to zoom), where the person is against the branch circle, and one button to take the photo. */
function FullMapView({
  geo,
  title,
  onClose,
  onNext,
  mode,
  canOffsite,
  mood,
  onMoodChange,
  note,
  onNoteChange,
}: {
  geo: Geo;
  title: string;
  onClose: () => void;
  onNext: () => void;
  mode: "in" | "out";
  /** The account holds `attendance:offsite` (ticked on its role, or granted by HR). */
  canOffsite: boolean;
  mood: AttendanceMood | undefined;
  onMoodChange: (m: AttendanceMood | undefined) => void;
  /** Clock-out outside the area: the optional note for HR, typed here instead of on a screen of its own. */
  note: string;
  onNoteChange: (v: string) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(note.length > 0);
  const mp = mapProps(geo);
  const inside = geo.distance != null && geo.radius != null ? geo.distance <= geo.radius : null;
  const acc = geo.me?.accuracy;
  const vague = isVagueFix(acc, geo.radius);
  const warn = inside === false || !!geo.gpsError || vague;
  // Clock-in outside the circle without the permission is refused by the server, so say so before the photo. Clock-out is never refused
  // (service.ts: the distance is only recorded). A vague fix may be GPS drift, so it never blocks.
  const blocked = mode === "in" && inside === false && !vague && !canOffsite;
  return (
    <div className="absolute inset-0 text-foreground">
      {mp.center ? (
        <TileMap center={mp.center} zoom={18} fitPoints={mp.fitPoints} fence={mp.fence} pin={mp.pin} me={mp.me} insets={{ top: 80, bottom: mode === "out" ? 420 : 320 }} interactive className="absolute inset-0" />
      ) : (
        <div className="absolute inset-0 gv-lg-bg" />
      )}
      <div className="gv-lg absolute inset-x-3.5 top-[calc(env(safe-area-inset-top)+0.625rem)] z-10 flex items-center gap-2.5 rounded-sm py-1.5 pr-4 pl-1.5">
        <button type="button" onClick={onClose} aria-label="ยกเลิก" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--lg-glass-strong)] active:scale-95">
          <X className="size-5" />
        </button>
        <p className="min-w-0 flex-1 truncate text-lg leading-snug font-bold">{title}</p>
      </div>
      <div className="gv-lg absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.875rem)] z-10 max-h-[calc(100%-7rem)] overflow-y-auto overscroll-contain rounded-lg px-[18px] pt-4 pb-[18px]">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full text-white ",
              warn ? "bg-warning" : "bg-primary",
            )}
          >
            {warn ? <AlertTriangle className="size-5" /> : <CheckCircle2 className="size-5" />}
          </span>
          <div className="min-w-0" role="status" aria-live="polite">
            <p className="text-lg leading-snug font-bold">
              {mapTitle(geo, inside, vague)}
            </p>
            <p className="text-sm text-muted-foreground">
              {geo.branchName ?? "ไม่ระบุสำนักงาน"}
              {geo.distance != null ? ` · ห่าง ${fmtM(geo.distance)} เมตร` : ""}
              {geo.radius != null ? ` · รัศมี ${fmtM(geo.radius)} ม.` : ""}
            </p>
          </div>
        </div>
        {acc != null && (
          <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
            {vague ? <AlertTriangle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" /> : <MapPin className="mt-1 size-4 shrink-0" aria-hidden="true" />}
            <span>
              {vague
                ? `สัญญาณ GPS ไม่ชัด (คลาดได้ ±${fmtM(acc)} เมตร) ลองเดินใกล้หน้าต่างหรือที่โล่ง แล้วรอสักครู่ ตำแหน่งจะแม่นขึ้น`
                : `ความแม่นยำ ±${fmtM(acc)} เมตร`}
            </span>
          </p>
        )}
        {(inside === false || geo.gpsError) && (
          <p className="mt-2 text-sm text-muted-foreground">
            {geo.gpsError
              ? "ถ่ายรูปต่อได้ ระบบจะลองหาตำแหน่งอีกครั้งตอนบันทึก"
              : mode === "out"
                ? "ลงเวลาออกงานได้ ระบบจะบันทึกระยะที่ห่างจากสำนักงานไว้"
                : blocked
                  ? "ลงเวลานอกพื้นที่ไม่ได้ เดินเข้าพื้นที่ทำงานก่อน หรือแจ้ง HR ขอสิทธิ์ลงเวลานอกพื้นที่"
                  : canOffsite
                    ? "ถ่ายรูปต่อได้ ระบบจะให้กรอกเหตุผลหลังถ่ายรูป"
                    : "ตำแหน่งยังไม่ชัด ถ่ายรูปต่อได้ ถ้ายังอยู่นอกพื้นที่ ระบบจะไม่รับการลงเวลา"}
          </p>
        )}
        {mode === "out" && (
          <div className="mt-3">
            <p id="mood-label" className="text-sm font-semibold">
              วันนี้เป็นอย่างไรบ้าง <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span>
            </p>
            <div role="group" aria-labelledby="mood-label" className="mt-1.5 grid grid-cols-4 gap-2">
              {MOOD_CHOICES.map((m) => {
                const on = mood === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onMoodChange(on ? undefined : m.value)}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center rounded-lg border-2 px-1 py-1.5 text-foreground transition active:scale-[0.96] motion-reduce:active:scale-100",
                      on ? "border-bar bg-primary/15 font-bold" : "border-[color:var(--field-border)] bg-card",
                      focusOutline,
                    )}
                  >
                    <span className="text-2xl leading-none" aria-hidden="true">{m.emoji}</span>
                    <span className="mt-0.5 text-sm leading-tight">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {mode === "out" && inside === false && (
          <div className="mt-3">
            {noteOpen ? (
              <label className="block text-sm font-semibold">
                หมายเหตุ <span className="font-normal text-muted-foreground">(ไม่บังคับ บอก HR ว่าออกไปทำอะไร)</span>
                <textarea
                  value={note}
                  onChange={(e) => onNoteChange(e.target.value)}
                  rows={2}
                  maxLength={300}
                  name="clock-out-note"
                  autoComplete="off"
                  placeholder="เช่น ไปพบลูกค้า / ปฏิบัติงานนอกสถานที่…"
                  className={cn("mt-1 w-full rounded-lg border-2 border-[color:var(--field-border)] bg-card p-2 text-base font-normal text-foreground", focusOutline)}
                />
              </label>
            ) : (
              <button
                type="button"
                onClick={() => setNoteOpen(true)}
                className={cn("min-h-11 rounded-full border-2 border-[color:var(--field-border)] bg-card px-4 text-sm font-semibold text-foreground", focusOutline)}
              >
                + เพิ่มหมายเหตุ (ไม่บังคับ)
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={onNext}
          autoFocus
          disabled={blocked}
          className={cn(PRIMARY_BTN, "mt-3 flex h-[56px] w-full items-center justify-center gap-2.5 text-lg disabled:opacity-50")}
        >
          <Camera className="size-6" aria-hidden="true" /> {mode === "in" ? "ถ่ายรูปลงเวลาเข้างาน" : "ถ่ายรูปลงเวลาออกงาน"}
        </button>
      </div>
    </div>
  );
}

function MoodStep({ onPick, onClose }: { onPick: (m?: AttendanceMood) => void; onClose: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2">
        <p className="text-base font-bold">ลงเวลาออกงาน</p>
        <button type="button" onClick={onClose} aria-label="ปิด" className={cn("flex size-11 items-center justify-center rounded-full", focusOutline)}>
          <X className="size-6" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        <h2 className="mt-4 text-2xl leading-snug font-bold">วันนี้เป็นอย่างไรบ้าง</h2>
        <p className="mt-1 text-base text-muted-foreground">เลือกหนึ่งอย่าง หรือกดข้ามได้</p>
        <div role="group" aria-label="อารมณ์วันนี้" className="mt-6 grid grid-cols-2 gap-3">
          {MOOD_CHOICES.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => onPick(m.value)}
              className={cn(
                "flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border-2 border-[color:var(--field-border)] bg-card px-2 py-4 text-foreground transition active:scale-[0.98] active:bg-muted motion-reduce:active:scale-100",
                focusOutline,
              )}
            >
              <span className="text-4xl leading-none" aria-hidden="true">{m.emoji}</span>
              <span className="text-base font-semibold">{m.label}</span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">ใช้ดูภาพรวมความรู้สึกของทีม ไม่ได้ใช้ประเมินผลงาน</p>
      </div>
      <div className="px-4 pt-2 pb-[max(env(safe-area-inset-bottom),16px)]">
        <button
          type="button"
          onClick={() => onPick(undefined)}
          className={cn("min-h-12 w-full rounded border-2 border-[color:var(--field-border)] bg-card text-base font-semibold text-foreground active:bg-muted", focusOutline)}
        >
          ข้าม
        </button>
      </div>
    </div>
  );
}

const PRIMARY_BTN =
  "rounded bg-primary text-base font-bold text-white transition hover:bg-primary-hover active:scale-[0.99] disabled:opacity-40 dark:bg-[#42a5f5] dark:text-[#06182c] dark:hover:bg-[#64b5f6]";
const CAM_PRIMARY_BTN =
  "rounded bg-white text-bar font-bold transition active:scale-95 motion-reduce:active:scale-100";

function PreviewStep({ photo, onRetake, onConfirm }: { photo: string; onRetake: () => void; onConfirm: () => void }) {
  // The photo is used by itself after a few seconds (no extra tap for a good one); "ถ่ายใหม่" is the only way to stop it.
  const [left, setLeft] = useState(AUTO_CONFIRM_SECONDS);
  const [held, setHeld] = useState(false);
  const confirmRef = useRef(onConfirm);
  confirmRef.current = onConfirm;
  useEffect(() => {
    if (held) return;
    if (left <= 0) {
      confirmRef.current();
      return;
    }
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left, held]);
  return (
    <div className="absolute inset-0 overflow-hidden" onPointerDown={() => setHeld(true)}>
      {/* The saved photo has the same shape as the camera view, so it fills the screen edge to edge with nothing cut off. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt="รูปถ่ายยืนยันตัวตน" className="absolute inset-0 size-full object-cover" />

      <div className={cn(CAM_GLASS, "absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.875rem)] rounded-lg px-4 pt-3.5 pb-4")}>
        {/* The spoken line is fixed; only the sighted countdown changes, so a screen reader is not interrupted every second. */}
        <p className="mb-3 text-center text-base font-semibold text-white">
          <span className="sr-only" role="status">รูปชัดไหม ถ้าไม่ชัดกด ถ่ายใหม่ ไม่เช่นนั้นระบบจะบันทึกให้เอง หรือแตะรูปเพื่อหยุดนับ</span>
          <span aria-hidden="true">{held ? "หยุดนับแล้ว กด ใช้รูปนี้ เมื่อพร้อม" : left > 0 ? `รูปชัดไหม จะบันทึกใน ${left} วินาที (แตะรูปเพื่อหยุด)` : "กำลังบันทึก"}</span>
        </p>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onRetake}
            className={cn(CAM_GLASS, "flex h-[58px] flex-1 flex-col items-center justify-center rounded text-sm font-semibold transition active:scale-95 motion-reduce:active:scale-100")}
          >
            <RotateCcw className="size-[18px]" aria-hidden="true" /> ถ่ายใหม่
          </button>
          <button type="button" onClick={onConfirm} className={cn(CAM_PRIMARY_BTN, "flex h-[58px] flex-[2.2] items-center justify-center gap-2 text-base")}>
            <Check className="size-5" aria-hidden="true" /> ใช้รูปนี้
          </button>
        </div>
      </div>
    </div>
  );
}

function ProcessingStep({ stage, hasPhoto }: { stage: "gps" | "save"; hasPhoto: boolean }) {
  const rows = [
    ...(hasPhoto ? [{ key: "photo", label: "ถ่ายรูปแล้ว", state: "done" as const }] : []),
    { key: "gps", label: "ตรวจสอบตำแหน่ง", state: stage === "gps" ? ("now" as const) : ("done" as const) },
    { key: "save", label: "บันทึกเวลา", state: stage === "save" ? ("now" as const) : ("wait" as const) },
  ];
  return (
    <div role="status" aria-live="polite" className="flex flex-1 items-center px-[18px] pb-16">
      <div className="gv-lg w-full rounded-lg px-[18px] py-6 text-center">
        <h2 className="text-xl leading-snug font-bold">{stage === "gps" ? "กำลังตรวจสอบตำแหน่ง" : "กำลังบันทึกเวลา"}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">รอสักครู่ ไม่ต้องปิดหน้านี้</p>
        <ol className="mt-4 grid gap-2.5 text-left">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-3 rounded-md border border-[var(--lg-edge)] bg-[var(--lg-glass-strong)] px-3 py-2.5 text-sm">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  r.state === "done" && "bg-primary text-primary-foreground",
                  r.state === "wait" && "bg-accent text-accent-foreground",
                  r.state === "now" && "bg-accent text-accent-foreground",
                )}
              >
                {r.state === "done" ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : r.state === "now" ? (
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-[spin_2.5s_linear_infinite]" aria-hidden="true" />
                ) : (
                  i + 1
                )}
              </span>
              <span className={cn(r.state === "wait" && "text-muted-foreground")}>{r.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function OffsiteStep({
  info,
  geo,
  reason,
  onReasonChange,
  onCancel,
  onConfirm,
  pending,
  actionLabel,
}: {
  info: { distance: number; branchName: string | null; permitted: boolean; optional?: boolean };
  geo: Geo;
  /** "ลงเวลาเข้างาน" or "ลงเวลาออกงาน", for the confirm button. */
  actionLabel: string;
  reason: string;
  onReasonChange: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
}) {
  const mp = mapProps({ ...geo, distance: info.distance });
  return (
    <div role="alert" className="absolute inset-0">
      {mp.center ? (
        <TileMap center={mp.center} zoom={17} fitPoints={mp.fitPoints} fence={mp.fence ? { ...mp.fence, outside: true } : undefined} pin={mp.pin} me={mp.me} line={geo.me && geo.branchAt ? [geo.branchAt, geo.me] : undefined} insets={{ top: 100, bottom: 260 }} className="absolute inset-0" />
      ) : (
        <div className="absolute inset-0 gv-lg-bg" />
      )}
      <div className="absolute inset-x-3.5 top-[calc(env(safe-area-inset-top)+0.625rem)]">
        <div className="gv-lg flex items-center gap-2.5 rounded-sm px-3.5 py-2">
          <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-warning text-white ">
            <AlertTriangle className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-base leading-snug font-bold">อยู่นอกพื้นที่ทำงาน</p>
            {/* May wrap onto a second line: the distance is the part that matters and sits at the end, so it must not be the part cut off. */}
            <p className="text-sm break-words text-muted-foreground">
              {info.branchName ? `${info.branchName} ` : ""}ห่าง {info.distance.toLocaleString("th-TH")} เมตร
            </p>
          </div>
        </div>
      </div>

      <div className="gv-lg absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.875rem)] rounded-lg px-[18px] pt-4 pb-[18px]">
        {info.permitted ? (
          <>
            {info.optional && <p className="mb-2 text-sm text-muted-foreground">ลงเวลาออกงานได้ตามปกติ บอก HR ได้ว่าออกไปทำอะไร</p>}
            <label htmlFor="offsite-reason" className="text-sm font-bold">
              {info.optional ? (
                <>
                  หมายเหตุ <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span>
                </>
              ) : (
                "เหตุผลที่อยู่นอกพื้นที่ (จำเป็น)"
              )}
            </label>
            <textarea
              id="offsite-reason"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder="เช่น ไปพบลูกค้า / ปฏิบัติงานนอกสถานที่"
              className={cn("mt-1.5 w-full rounded-md border-[1.5px] border-[var(--lg-field)] bg-[var(--lg-in)] p-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary", focusOutline)}
            />
            <div className="mt-3 grid grid-cols-[1fr_1.4fr] gap-2.5">
              <button type="button" onClick={onCancel} className="h-[54px] rounded border-[1.5px] border-[var(--lg-field)] bg-[var(--lg-in)] text-base font-bold text-foreground">
                ยกเลิก
              </button>
              <button type="button" onClick={onConfirm} disabled={(!info.optional && !reason.trim()) || pending} className={cn(PRIMARY_BTN, "flex h-[54px] items-center justify-center gap-2 text-base")}>
                {pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-[spin_2.5s_linear_infinite]" /> : <Check className="size-4" />} ยืนยัน{actionLabel}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-base font-bold text-warning">คุณยังไม่ได้รับสิทธิ์{actionLabel}นอกพื้นที่บริษัท</p>
            <p className="mt-1 text-sm text-muted-foreground">สิทธิ์นี้ HR เป็นผู้ติ๊กให้เป็นรายคน หากจำเป็นต้องทำงานนอกสถานที่ ติดต่อ HR เพื่อขอสิทธิ์</p>
            <button type="button" onClick={onCancel} className={cn(PRIMARY_BTN, "mt-3 h-[54px] w-full")}>
              กลับหน้าหลัก
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ErrorStep({ message, onRetry, onCancel }: { message: string | null; onRetry: () => void; onCancel: () => void }) {
  return (
    <div role="alert" className="flex flex-1 items-center px-[18px] pb-16">
      <div className="gv-lg w-full rounded-lg px-[18px] py-6 text-center">
        <span className="mx-auto flex size-[68px] items-center justify-center rounded-full bg-destructive text-white ">
          <X className="size-8" aria-hidden="true" />
        </span>
        <h2 className="mt-3 text-xl leading-snug font-bold">ลงเวลาไม่สำเร็จ</h2>
        <p className="mt-1 text-sm text-muted-foreground">{message ?? "ตรวจสัญญาณอินเทอร์เน็ต แล้วกด ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR"}</p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onCancel} className="h-[54px] rounded border-[1.5px] border-[var(--lg-field)] bg-[var(--lg-in)] text-base font-bold text-foreground">
            ยกเลิก
          </button>
          <button type="button" onClick={onRetry} className={cn(PRIMARY_BTN, "h-[54px]")}>
            ลองใหม่
          </button>
        </div>
      </div>
    </div>
  );
}

function SuccessStep({
  mode,
  record,
  isLate,
  photo,
  geo,
  onDone,
}: {
  mode: "in" | "out";
  record: {
    clockInAt: string | null;
    clockOutAt: string | null;
    clockInDistance: number | null;
    clockOutDistance: number | null;
  } | null;
  isLate?: boolean;
  photo: string | null;
  geo: Geo;
  onDone: () => void;
}) {
  const fmtTime = (iso: string | null | undefined) =>
    iso ? new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso)) : "--:--";
  const fmtDate = () => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date());
  const time = mode === "in" ? record?.clockInAt : record?.clockOutAt;
  const distance = mode === "in" ? record?.clockInDistance : record?.clockOutDistance;
  const worked =
    record?.clockInAt && record?.clockOutAt
      ? (() => {
          const mins = Math.round((new Date(record.clockOutAt!).getTime() - new Date(record.clockInAt!).getTime()) / 60000);
          return `${Math.floor(mins / 60)} ชม. ${mins % 60} นาที`;
        })()
      : "-";
  const mp = mapProps(geo);
  // Show where the time was saved, not the distance guess from before the save.
  const where = geo.me ?? geo.branchAt;

  return (
    <div role="status" aria-live="polite" className="absolute inset-0">
      {where ? (
        <TileMap
          center={where}
          zoom={18}
          fence={mp.fence ? { ...mp.fence, outside: false } : undefined}
          pin={mp.pin}
          me={mp.me}
          insets={{ top: 60, bottom: 400 }}
          className="absolute inset-0"
        >
          <span className="absolute top-[calc(env(safe-area-inset-top)+0.75rem)] left-3 z-10 inline-flex min-h-[30px] items-center gap-1.5 rounded-sm bg-white/90 px-2.5 text-sm font-bold text-success ">
            <CheckCircle2 className="size-4" aria-hidden="true" /> บันทึกที่จุดนี้ {fmtTime(time)}
          </span>
        </TileMap>
      ) : (
        <div className="gv-lg-bg absolute inset-0" />
      )}

      <div className="gv-lg absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.875rem)] rounded-lg px-[18px] pt-5 pb-[18px]">
        <div className="flex items-center gap-3">
          <span className="gv-confirm flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-white ">
            <CheckCircle2 className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xl leading-snug font-bold">{mode === "in" ? "ลงเวลาเข้างานแล้ว" : "ลงเวลาออกงานแล้ว"}</p>
            <p className="text-sm text-muted-foreground">
              {fmtDate()}
              {geo.branchName ? ` · ${geo.branchName}` : ""}
              {distance != null ? ` · ห่าง ${Math.round(distance).toLocaleString("th-TH")} เมตร` : ""}
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <p className="text-4xl leading-tight font-bold tabular-nums">
            {fmtTime(time)} <span className="text-base font-semibold">น.</span>
          </p>
          {isLate && <StatusChip tone="warning" label="มาสาย" className="px-3 py-1 text-sm" />}
        </div>
        <dl className="mt-3 grid grid-cols-3 rounded-md border border-[var(--lg-edge)] bg-[var(--lg-glass-strong)] py-2.5 text-center">
          <div>
            <dt className="text-sm text-muted-foreground">เวลาเข้า</dt>
            <dd className="font-mono text-base font-bold tabular-nums">{fmtTime(record?.clockInAt)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">เวลาออก</dt>
            <dd className="font-mono text-base font-bold tabular-nums">{fmtTime(record?.clockOutAt)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">เวลาทำงาน</dt>
            <dd className="font-mono text-base font-bold tabular-nums">{worked}</dd>
          </div>
        </dl>
        <div className="mt-3 flex items-center gap-3">
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="รูปที่ถ่าย" className="size-[58px] shrink-0 rounded-md object-cover" />
          )}
          <button type="button" onClick={onDone} className={cn(PRIMARY_BTN, "h-[58px] flex-1")}>
            กลับหน้าหลัก
          </button>
        </div>
      </div>
    </div>
  );
}
