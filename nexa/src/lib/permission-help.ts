/**
 * Where a person turns the camera or location permission back on. The place differs: iPhone and iPad keep it in the phone's Settings
 * (Safari, or the home-screen app, which has no address bar), Android Chrome keeps it behind the padlock next to the address, and an
 * installed Android app keeps it in the app's own info page. One sentence per case, so the message names a place that exists on this phone.
 */

type Device = "ios" | "android-app" | "browser";

/** Same iPhone/iPad test as components/pwa/install-kind.ts (an iPad in desktop mode reports MacIntel with touch). */
function deviceKind(): Device {
  if (typeof navigator === "undefined") return "browser";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  const installed = typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches;
  return /Android/.test(ua) && installed ? "android-app" : "browser";
}

/** Shown when the person has not allowed the camera. The first words stay "ยังไม่อนุญาตให้ใช้กล้อง". */
export function cameraDeniedHelp(): string {
  switch (deviceKind()) {
    case "ios":
      return "ยังไม่อนุญาตให้ใช้กล้อง ไปที่ ตั้งค่า แล้วหา Safari เปิดสิทธิ์กล้องเป็น อนุญาต จากนั้นปิดแอปแล้วเปิดใหม่";
    case "android-app":
      return "ยังไม่อนุญาตให้ใช้กล้อง กดค้างที่ไอคอน GV One เลือก ข้อมูลแอป > สิทธิ์ > กล้อง เป็น อนุญาต แล้วเปิดหน้านี้ใหม่";
    default:
      return "ยังไม่อนุญาตให้ใช้กล้อง เปิดสิทธิ์กล้องให้เว็บนี้ในตั้งค่าเบราว์เซอร์ (ไอคอนแม่กุญแจข้างช่องที่อยู่เว็บ) แล้วเปิดหน้านี้ใหม่";
  }
}

/**
 * Shown when the person has not allowed location. features/attendance/clock-card.tsx tells "denied" apart by the word "อนุญาต",
 * so every variant keeps it.
 */
export function locationDeniedHelp(): string {
  switch (deviceKind()) {
    case "ios":
      return "ยังไม่ได้อนุญาตตำแหน่ง ไปที่ ตั้งค่า > ความเป็นส่วนตัวและความปลอดภัย > บริการตำแหน่ง เปิดให้ Safari แล้วกด ลองใหม่";
    case "android-app":
      return "ยังไม่ได้อนุญาตตำแหน่ง กดค้างที่ไอคอน GV One เลือก ข้อมูลแอป > สิทธิ์ > ตำแหน่ง เป็น อนุญาต แล้วกด ลองใหม่";
    default:
      return "ยังไม่ได้อนุญาตตำแหน่ง เปิดในตั้งค่าเบราว์เซอร์ แล้วกด ลองใหม่";
  }
}
