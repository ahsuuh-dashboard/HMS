import { z } from "zod";
import { objectIdSchema as id } from "./auth.js";
export const reportPermissions = ["reports.view", "reports.export"] as const;
export const reportKinds = z.enum([
  "registrations",
  "appointments",
  "revenue",
  "laboratory",
  "stock",
  "performance",
]);
export const reportPeriod = z
  .strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => {
    const interval = Date.parse(to) - Date.parse(from);
    return interval >= 0 && interval <= 30 * 86_400_000;
  }, "Use a date range of 1–31 days.");
export const reportResult = z.object({
  title: z.string(),
  from: z.iso.date(),
  to: z.iso.date(),
  timeZone: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.union([z.string(), z.number().finite()]))),
});
export const notificationKinds = z.enum([
  "APPOINTMENT_REMINDER",
  "LAB_FINALIZED",
  "LOW_STOCK",
  "SUBSCRIPTION_EXPIRY",
  "HOSPITAL_SUSPENDED",
  "ADMINISTRATIVE",
]);
export const notificationRecord = z.object({
  id,
  kind: notificationKinds,
  message: z.string(),
  hospitalName: z.string(),
  createdAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});
export const notificationPage = z.object({
  items: z.array(notificationRecord),
  nextCursor: id.nullable(),
});
export type ReportKind = z.infer<typeof reportKinds>;
export type NotificationKind = z.infer<typeof notificationKinds>;
