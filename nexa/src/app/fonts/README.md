# Roboto (Latin) — เก็บไว้ในโปรเจกต์

ไฟล์ woff2 ชุดอักษรละติน น้ำหนัก 400, 500, 700 จากแพ็กเกจ npm `@fontsource/roboto` เวอร์ชัน 5.3.1
สัญญาอนุญาต: SIL Open Font License 1.1 (ไฟล์ LICENSE.txt ในโฟลเดอร์นี้)
ใช้ผ่าน `next/font/local` ใน `src/app/layout.tsx` และ `src/app/global-error.tsx`

เหตุผล: ก่อนหน้านี้ใช้ `next/font/google` ซึ่งดึงฟอนต์จาก Google ตอน build และล้มเป็นระยะเมื่อ Google ตอบกลับมาในรูปแบบที่ Next.js อ่านไม่ได้ (ดู PR ที่เพิ่มไฟล์นี้)
Roboto ไม่มีอักษรไทย ตัวอักษรไทยใช้ฟอนต์ของเครื่องตามรายการสำรองใน `globals.css` เหมือนเดิม
