/**
 * The fallback message when an action fails and the server gave no reason of its own (owner's copy rule: say what
 * happened and what to do next). A dropped connection already arrives with its own Thai message from lib/api/client.ts,
 * so this is for the rare case with nothing better to say.
 *
 * @param action The action as the button names it, e.g. "ส่งคำขอลา", "บันทึก".
 * @returns e.g. "ส่งคำขอลาไม่สำเร็จ ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR"
 */
export function failText(action: string): string {
  return `${action}ไม่สำเร็จ ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR`;
}
