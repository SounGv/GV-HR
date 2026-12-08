/**
 * Shrinks a phone photo to a JPEG data URL that fits `maxBytes`. Used before
 * leave/expense attachments are stored as base64 (there is no file-upload API).
 */

const STEPS: { edge: number; quality: number }[] = [
  { edge: 1600, quality: 0.82 },
  { edge: 1280, quality: 0.72 },
  { edge: 1024, quality: 0.6 },
  { edge: 800, quality: 0.5 },
  { edge: 640, quality: 0.42 },
];

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("อ่านไฟล์นี้ไม่ได้ เลือกไฟล์ใหม่"));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("เปิดรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPEG หรือเลือกจากคลังรูป"));
    img.onload = () => resolve(img);
    img.src = src;
  });
}

function drawJpeg(img: HTMLImageElement, edge: number, quality: number): string {
  const scale = Math.min(1, edge / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("เครื่องนี้ย่อรูปไม่ได้ ลองแนบจากเครื่องอื่น");
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", quality);
}

/** True when this file should be shrunk before the 3 MB data-URL cap. */
export function shouldCompressImage(file: File): boolean {
  return isImageFile(file);
}

/**
 * Returns a JPEG data URL no longer than `maxBytes`. Throws a Thai message when
 * the picture still will not fit (rare after three shrink steps).
 */
export async function compressImageToDataUrl(file: File, maxBytes: number): Promise<string> {
  const img = await loadImage(await readAsDataUrl(file));
  let last = "";
  for (const step of STEPS) {
    last = drawJpeg(img, step.edge, step.quality);
    if (last.length <= maxBytes) return last;
  }
  throw new Error("รูปยังใหญ่เกินไปหลังย่อแล้ว ลองถ่ายใหม่ให้ใกล้ขึ้นหรือตัดขอบ");
}

export { readAsDataUrl };
