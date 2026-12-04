import { z } from "zod";

export const sendNotificationSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, "เลือกผู้รับอย่างน้อย 1 คน").max(500),
  title: z.string().trim().min(1, "ใส่หัวข้อ").max(200),
  body: z.string().trim().min(1, "ใส่ข้อความ").max(2000),
});
export type SendNotificationInput = z.infer<typeof sendNotificationSchema>;
